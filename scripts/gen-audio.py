# 游戏音效重制（第 68 轮）：程序化合成 12 枚休闲音效，替换 sfxr 电子味旧音。
# 配方依据 docs 调研（pop 指数滑频 / ADSR / 低通噪声层 / 琶音奖励 / 下行判负）：
#   merge  正弦 620→220Hz 滑落 60ms + 8ms 噪声 click（"啵"感）；运行时按果级调 playbackRate 做音阶递增
#   stone  三角 180→80Hz 80ms + 20ms 低通噪声 thump（落地"咚"）
#   coin   双音上行 B5→E6（playCoin 范式）
#   error  三角 400→150Hz 350ms + 低八度层（判负下行）
#   tap/move  短噪声 burst + 正弦点（UI 最轻）
#   win    C5-E5-G5 琶音 + C6 尾音
#   line   上行滑扫 + 噪声 swish；shuffle 6 连 blip；skill-* 爆炸/风/冰
# 统一：44.1kHz 单声道 16bit、3ms 起音 / 30ms 收尾防爆音、峰值 -3dBFS 归一。
# 用法：<bundled-python> scripts/gen-audio.py   （覆盖 build/app/audio/*.wav）
import os
import wave
import numpy as np

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'build', 'app', 'audio')
rng = np.random.default_rng(20261206)


def t_axis(dur):
    return np.arange(int(SR * dur)) / SR


def env(dur, attack=0.003, decay=None):
    n = max(1, int(SR * dur))
    t = t_axis(dur)
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    d = np.exp(-t / (decay if decay else dur / 3))
    e = a * d
    tail = min(int(SR * 0.03), n)
    if tail > 1:
        e[-tail:] *= np.linspace(1, 0, tail)
    head = min(int(SR * 0.003), n)
    if head > 1:
        e[:head] *= np.linspace(0, 1, head)
    return e


def glide(f0, f1, dur, wave='sine', attack=0.003, decay=None):
    t = t_axis(dur)
    f = f0 * (f1 / f0) ** (t / dur)
    ph = 2 * np.pi * np.cumsum(f) / SR
    if wave == 'sine':
        x = np.sin(ph)
    else:  # 三角波（谐波更柔）
        x = 2 / np.pi * np.arcsin(np.sin(ph))
    return x * env(dur, attack, decay)


def tone(f, dur, wave='sine', attack=0.003, decay=None):
    return glide(f, f, dur, wave, attack, decay)


def lowpass(x, cutoff):
    a = 1 - np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += a * (x[i] - acc)
        y[i] = acc
    return y


def noise(dur, cutoff, amp=1.0):
    n = int(SR * dur)
    return lowpass(rng.standard_normal(n), cutoff) * amp


def mix(*parts):
    n = max(len(p) for p in parts)
    out = np.zeros(n)
    for p in parts:
        out[:len(p)] += p
    return out


def save(name, x):
    peak = np.max(np.abs(x)) or 1.0
    x = x / peak * 0.708  # -3 dBFS
    data = (x * 32767).astype(np.int16)
    with wave.open(os.path.join(OUT, name), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    print(f'{name}: {len(x)/SR*1000:.0f}ms')


os.makedirs(OUT, exist_ok=True)

# merge：圆润"啵"（运行时按果级调 playbackRate 做音高阶梯）
pop = glide(620, 220, 0.06, attack=0.002, decay=0.055)
click = noise(0.008, 2000, 0.15)
save('merge.wav', mix(pop, click))

# stone：落地低"咚"
thump = glide(180, 80, 0.08, wave='tri', attack=0.003, decay=0.075)
tn = noise(0.02, 800, 0.2)
save('stone.wav', mix(thump, tn))

# coin：双音上行（B5→E6）
c = mix(
    tone(987.77, 0.08, attack=0.002, decay=0.07),
    np.concatenate([np.zeros(int(SR * 0.08)), tone(1318.51, 0.27, attack=0.002, decay=0.16)]),
)
save('coin.wav', c)

# error：判负下行（三角滑落 + 低八度层）
e1 = glide(400, 150, 0.35, wave='tri', attack=0.01, decay=0.30)
e2 = glide(200, 75, 0.35, wave='sine', attack=0.01, decay=0.30) * 0.5
save('error.wav', mix(e1, e2))

# tap：UI 短脆（轻）
tap = tone(800, 0.015, attack=0.001, decay=0.008)
t1 = noise(0.008, 2500, 0.5) * env(0.008, 0.001, 0.004)
tap[:len(t1)] += t1
save('tap.wav', tap)

# move：更轻的点
mv = tone(620, 0.012, attack=0.001, decay=0.007)
mn = noise(0.004, 2000, 0.25)
save('move.wav', mix(mv, mn))

# win：C5-E5-G5 琶音 + C6 尾音
w1 = tone(523.25, 0.09, attack=0.002, decay=0.08)
w2 = tone(659.25, 0.09, attack=0.002, decay=0.08)
w3 = tone(783.99, 0.09, attack=0.002, decay=0.08)
w4 = tone(1046.5, 0.40, attack=0.003, decay=0.28)
pad = lambda x: np.concatenate([x, np.zeros(int(SR * 0.09))])
win = np.concatenate([pad(w1), pad(w2), pad(w3), w4])
save('win.wav', win)

# line：上行滑扫 + swish
ln = glide(320, 760, 0.10, attack=0.003, decay=0.09)
sw = noise(0.08, 3000, 0.18) * env(0.08, 0.01, 0.06)
ln[:len(sw)] += sw
save('line.wav', ln)

# skill-blast：低频爆炸 + 噪声冲击
b1 = glide(130, 45, 0.25, wave='sine', attack=0.002, decay=0.18)
b2 = noise(0.26, 1200, 0.55) * env(0.26, 0.002, 0.16)
save('skill-blast.wav', mix(b1, b2))

# skill-whoosh：风声（噪声涌动，低通 1.5k）
wh = noise(0.35, 1500, 1.0) * env(0.35, 0.08, 0.16)
save('skill-whoosh.wav', wh)

# skill-freeze：冰晶（高频泛音簇）
fr = mix(*(tone(f, 0.5, attack=0.03, decay=0.22) for f in (2093, 2637, 3136)))
save('skill-freeze.wav', fr / 3)

# shuffle：6 连 blip（固定种子随机）
blips = []
for i in range(6):
    f = float(rng.uniform(420, 880))
    blips.append(tone(f, 0.045, attack=0.002, decay=0.03))
    blips.append(np.zeros(int(SR * 0.005)))
save('shuffle.wav', np.concatenate(blips))

# pour：倒水（滤波噪声涌动 + 轻滑频，清泉分流用）
pn = noise(0.38, 2600, 1.0) * env(0.38, 0.05, 0.20)
pt = glide(700, 520, 0.38, attack=0.02, decay=0.22) * 0.25
save('pour.wav', mix(pn, pt))

# seal：封口"啵+叮"（合成大西瓜式短促奖励，运行时按完成序调 playbackRate 升调）
se1 = glide(520, 260, 0.07, attack=0.002, decay=0.06)
se2 = tone(1046, 0.16, attack=0.002, decay=0.12)
save('seal.wav', mix(se1, np.concatenate([np.zeros(int(SR * 0.05)), se2])))

print('done ->', OUT)
