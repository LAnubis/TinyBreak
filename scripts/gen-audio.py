# -*- coding: utf-8 -*-
"""TinyBreak 音效合成 v3（第 91 轮：质感重做——钟形泛音/柔和包络/混响尾/软限幅）。
前代 v1（第 28 轮）纯正弦+噪声；v2（第 62 轮）滑音+ADSR；本轮目标是"好听"：
 - bell() 钟形泛音（基音+非整数泛音+指数衰减）——叮/币/合成/胜利的核心音色
 - reverb() 简易 Schroeder 混响——余韵与空间感
 - soft() tanh 软限幅——杜绝削波硬边
 - 封口"叮"（用户点名）：啵 + 长 0.85s 泛音铃 + 闪粉尾
输出 build/app/audio/*.wav（44.1k 16bit 单声道）；并出波形一览图供目检包络。
"""
import numpy as np
import wave, os, struct
from PIL import Image, ImageDraw

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'build', 'app', 'audio')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20261206)


def env(n, attack=0.004, decay=None, curve=3.0):
    """柔和包络：快起指数落（decay=None 时用整段长度）"""
    if decay is None:
        decay = n / SR
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1) ** 1.4
    d = np.exp(-curve * t / decay)
    return a * d


def tone(f, dur, attack=0.004, decay=None, curve=3.0, amp=1.0):
    n = int(SR * dur)
    t = np.arange(n) / SR
    return np.sin(2 * np.pi * f * t) * env(n, attack, decay, curve) * amp


def tri(f, dur, attack=0.004, decay=None, curve=3.0, amp=1.0):
    n = int(SR * dur)
    t = np.arange(n) / SR
    ph = 2 * np.pi * f * t
    return (2 / np.pi) * np.arcsin(np.sin(ph)) * env(n, attack, decay, curve) * amp


def glide(f0, f1, dur, attack=0.003, decay=None, curve=3.0, amp=1.0):
    n = int(SR * dur)
    t = np.arange(n) / SR
    k = np.clip(t / dur, 0, 1)
    f = f0 * (f1 / f0) ** k
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * env(n, attack, decay, curve) * amp


def bell(f, dur, amp=1.0, partials=(1.0, 2.01, 3.02, 4.25), weights=(1.0, 0.42, 0.2, 0.09), decay=None):
    """钟形泛音铃：非整数泛音比 + 每个分音独立衰减（高音衰更快）= 金属"叮"质感"""
    n = int(SR * dur)
    t = np.arange(n) / SR
    d = decay if decay is not None else dur * 0.55
    out = np.zeros(n)
    for p, w in zip(partials, weights):
        out += w * np.sin(2 * np.pi * f * p * t) * env(n, 0.002, d / (1 + 0.35 * (p - 1)), 3.4)
    return out / sum(weights) * amp


def noise(dur, cutoff=4000, amp=1.0, attack=0.004, decay=None, curve=3.0):
    n = int(SR * dur)
    x = rng.standard_normal(n)
    # 简易两阶低通（频域软斜坡，避免数字滤波器相位怪声）
    X = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, 1 / SR)
    X *= 1 / (1 + (freqs / cutoff) ** 2)
    x = np.fft.irfft(X, n)
    return x * env(n, attack, decay, curve) * amp


def bpnoise(dur, f0, f1, amp=1.0, attack=0.01, decay=None, curve=2.2):
    """带通扫频噪声（whoosh / pour 用）"""
    n = int(SR * dur)
    x = rng.standard_normal(n)
    X = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, 1 / SR)
    k = np.clip(freqs / 60, 0, 1)
    X *= k  # 高通
    x = np.fft.irfft(X, n)
    t = np.arange(n) / SR
    kk = np.clip(t / dur, 0, 1)
    f = f0 * (f1 / f0) ** kk
    # 振幅随扫频共振感起伏
    wob = 0.75 + 0.25 * np.sin(2 * np.pi * np.cumsum(f * 0.02) / SR * SR / SR * SR * 0 + 2 * np.pi * 6 * t)
    return x * wob * env(n, attack, decay, curve) * amp


def reverb(x, amt=0.22, room=0.28):
    """Schroeder-lite：4 组梳状 + 2 级全通，给余韵"""
    n = len(x)
    out = np.zeros(n)
    for delay_ms, g in ((29.7, 0.78), (37.1, 0.75), (41.1, 0.72), (43.7, 0.7)):
        d = int(SR * delay_ms / 1000)
        buf = x.copy()
        fb = g * room
        for i in range(d, n):
            buf[i] += fb * buf[i - d]
        out += buf / 4
    for delay_ms, g in ((5.0, 0.7), (1.7, 0.7)):
        d = int(SR * delay_ms / 1000)
        y = np.zeros(n)
        for i in range(d, n):
            y[i] = -g * out[i] + out[i - d] + g * y[i - d]
        out = y
    return (1 - amt) * x + amt * out


def mix(*tracks):
    n = max(len(t) for t in tracks)
    out = np.zeros(n)
    for t in tracks:
        out[:len(t)] += t
    return out


def soft(x):
    """tanh 软限幅：无削波硬边"""
    return np.tanh(x * 1.25) / np.tanh(1.25)


def save(name, x):
    x = soft(x)
    peak = np.max(np.abs(x)) + 1e-9
    x = x / peak * 0.708  # -3dBFS
    data = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(os.path.join(OUT, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(data.tobytes())
    end_drop = abs(float(x[-1]))
    print(f'{name}: {len(x)/SR*1000:.0f}ms · 尾压 {end_drop:.3f}')
    return x


# ── 逐条设计（响度由 VOLUME 表控，此处统一 -3dBFS 峰值） ──
waves = {}
# tap：轻木鱼（基音+二次泛音短铃）
waves['tap'] = mix(bell(760, 0.09, 0.9, partials=(1, 2.7), weights=(1, 0.3)), noise(0.012, 3000, 0.25, decay=0.01))
# move：轻风（带通噪声涌动）
waves['move'] = bpnoise(0.13, 320, 900, 0.9, decay=0.1)
# stone：暖木叩（低频滑落+柔噪底）
waves['stone'] = mix(glide(170, 88, 0.13, decay=0.09), noise(0.05, 260, 0.5, decay=0.035))
# merge：大三度双音铃（C5→E5）+ 闪粉——合成的爽点
waves['merge'] = mix(bell(523, 0.26, 0.9), mix(np.zeros(int(SR * 0.062)), bell(659, 0.34, 0.8)), noise(0.12, 6500, 0.12, decay=0.09))
# coin：双音叮（B5→E6）+ 亮尾
waves['coin'] = mix(bell(988, 0.14, 0.85), mix(np.zeros(int(SR * 0.058)), bell(1319, 0.32, 0.9)), noise(0.1, 8000, 0.1, decay=0.08))
# error：温柔"咚咚"（三角双拍低拍，不刺耳）
waves['error'] = mix(tri(233, 0.1, decay=0.07), mix(np.zeros(int(SR * 0.085)), tri(196, 0.13, decay=0.09)))
# win：五音钟琴（C-D-E-G-A 五声）+ 混响
pent = [523, 587, 659, 784, 880]
w_win = np.zeros(int(SR * 1.25))
for i, f in enumerate(pent):
    seg = bell(f, 0.62, 0.82 - i * 0.04)
    st = int(SR * 0.082 * i)
    w_win[st:st + len(seg)] += seg
waves['win'] = reverb(w_win, 0.26)
# skill-blast：爆（低频轰+柔噪爆+闪尾）
waves['skill-blast'] = mix(mix(glide(240, 46, 0.28, decay=0.2), noise(0.2, 900, 0.75, decay=0.15)), noise(0.22, 7000, 0.14, decay=0.16))
# skill-whoosh：带通扫风
waves['skill-whoosh'] = bpnoise(0.38, 260, 1700, 1.0, decay=0.3)
# skill-freeze：冰晶三音簇（高音铃群）+ 混响
w_fz = mix(bell(1046, 0.6, 0.7), bell(1244, 0.55, 0.55), bell(1568, 0.5, 0.4))
waves['skill-freeze'] = reverb(w_fz, 0.3)
# shuffle：软气泡 blips
blips = []
for i in range(6):
    f = float(rng.uniform(480, 860))
    blips.append(np.zeros(int(SR * 0.006)))
    blips.append(bell(f, 0.055, 0.55, partials=(1, 2.4), weights=(1, 0.25)))
waves['shuffle'] = mix(*blips)
# line：上行小琶音（E-G-A-B）+ 亮尾
arp = [659, 784, 880, 988]
w_line = np.zeros(int(SR * 0.72))
for i, f in enumerate(arp):
    seg = bell(f, 0.38, 0.72)
    st = int(SR * 0.05 * i)
    w_line[st:st + len(seg)] += seg
waves['line'] = reverb(mix(w_line, noise(0.16, 8000, 0.1, decay=0.12)), 0.2)
# pour：水流（带通涌动+气泡上滑）
bub = np.zeros(int(SR * 0.4))
for i in range(5):
    st = int(SR * 0.055 * i + rng.uniform(0, 0.02) * SR)
    seg = glide(320 + i * 40, 520 + i * 55, 0.05, decay=0.04, amp=0.4)
    bub[st:st + len(seg)] += seg
waves['pour'] = mix(bpnoise(0.38, 900, 2300, 0.8, decay=0.28), bub)
# seal：啵 + ★长叮★（用户点名）——0.85s 泛音铃 + 闪粉尾 + 混响余韵
ding = mix(bell(1318, 0.85, 1.0, partials=(1.0, 2.02, 3.05, 4.3, 5.9), weights=(1, 0.5, 0.26, 0.13, 0.07)),
           noise(0.24, 9000, 0.12, decay=0.2))
pop = glide(430, 175, 0.07, decay=0.05, amp=0.8)
waves['seal'] = reverb(mix(pop, mix(np.zeros(int(SR * 0.045)), ding)), 0.3)

for name, x in waves.items():
    save(name + '.wav', x)

# ── 波形一览图（目检包络/削波/尾压） ──
names = list(waves.keys())
cw, ch = 360, 90
cols = 3
rows = (len(names) + cols - 1) // cols
img = Image.new('RGB', (cw * cols, ch * rows), (18, 22, 34))
dr = ImageDraw.Draw(img)
for idx, name in enumerate(names):
    x = waves[name]
    x = soft(x); x = x / (np.max(np.abs(x)) + 1e-9)
    ox, oy = (idx % cols) * cw, (idx // cols) * ch
    dr.text((ox + 10, oy + 6), name, fill=(120, 220, 200))
    mid = oy + ch // 2 + 8
    step = max(1, len(x) // (cw - 20))
    for px in range(cw - 20):
        seg = x[px * step:(px + 1) * step]
        if len(seg) == 0: continue
        lo, hi = float(np.min(seg)), float(np.max(seg))
        dr.line((ox + 10 + px, mid - hi * 28, ox + 10 + px, mid - lo * 28), fill=(80, 200, 255))
    dr.line((ox + 10, mid, ox + cw - 10, mid), fill=(50, 60, 80))
sheet = os.path.join(os.path.dirname(__file__), '..', 'build', 'selftest', 'shots', '37-audio-sheet.png')
img.save(sheet)
print('波形一览:', sheet)
