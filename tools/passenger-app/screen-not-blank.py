# Used by .github/workflows/passenger-app.yml on the simulator screenshot:
# exits 1 when the screen is (nearly) one colour, i.e. the app shows nothing.
# How much of a PNG screenshot is one colour: a blank page is nearly all one.
import sys, zlib, struct, collections
def pixels(path):
    data = open(path, 'rb').read()
    assert data[:8] == b'\x89PNG\r\n\x1a\n', 'not a PNG'
    pos, idat, w = 8, b'', 0
    while pos < len(data):
        n, kind = struct.unpack('>I4s', data[pos:pos + 8]); body = data[pos + 8:pos + 8 + n]; pos += 12 + n
        if kind == b'IHDR':
            w, h, depth, ctype, _, _, interlace = struct.unpack('>IIBBBBB', body)
            assert depth == 8 and ctype in (2, 6) and interlace == 0, 'unsupported PNG'
            bpp = 3 if ctype == 2 else 4
        elif kind == b'IDAT': idat += body
    raw = zlib.decompress(idat); stride = w * bpp; prev = bytearray(stride); out = []; i = 0
    for _ in range(h):
        f = raw[i]; line = bytearray(raw[i + 1:i + 1 + stride]); i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out.append(bytes(line)); prev = line
    return w, h, bpp, out
w, h, bpp, rows = pixels(sys.argv[1])
counts = collections.Counter()
for r in rows[::4]:
    for x in range(0, len(r), bpp * 4): counts[r[x:x + 3]] += 1
total = sum(counts.values()); top, n = counts.most_common(1)[0]
share = n / total
print(f'{w}x{h}: {len(counts)} colours sampled; the most common (#{top.hex()}) covers {share:.0%} of the screen')
sys.exit(1 if share > 0.97 or len(counts) < 20 else 0)
