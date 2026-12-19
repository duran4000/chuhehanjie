import sys
from PIL import Image

def analyze(path, cols=64):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    rows = max(1, int(cols * H / W * 0.5))
    small = im.resize((cols, rows), Image.BOX)
    px = small.load()
    print(f'== {path} {W}x{H} grid {cols}x{rows}')
    chars = ' .:-=+*#%@'
    for y in range(rows):
        line = ''
        for x in range(cols):
            r, g, b = px[x, y]
            lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
            # hue hint
            if lum < 0.08: c = ' '
            else:
                idx = min(9, int(lum * 9.99))
                c = chars[idx]
            # 红色标记
            if r > 120 and r > g * 1.6 and r > b * 1.6 and lum > 0.25: c = 'R'
            # 金色/黄色
            if r > 170 and g > 130 and b < 130 and lum > 0.5: c = 'Y'
            line += c
        print(line)
    # 统计
    colors = im.getcolors(maxcolors=W * H)
    colors.sort(reverse=True)
    print('top colors:', [(c, '#%02x%02x%02x' % rgb) for c, rgb in colors[:8]])

if __name__ == '__main__':
    for p in sys.argv[1:]:
        analyze(p)
