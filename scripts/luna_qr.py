#!/usr/bin/env python3
"""Minimal pure-stdlib QR Code generator (byte mode, versions 1-10, ECC L/M/Q/H).

Designed for the LUNA self-hosted installer terminal pairing flow. No external
dependencies. Produces a QR matrix and a compact terminal (Unicode half-block)
rendering that can be scanned by phone cameras.
"""
from __future__ import annotations

import argparse
import sys
from typing import List

# GF(256) with primitive polynomial 0x11d for QR Reed-Solomon.
_EXP = [0] * 512
_LOG = [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _EXP[_i] = _EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _EXP[_LOG[a] + _LOG[b]]


def _poly_mul(p: List[int], q: List[int]) -> List[int]:
    r = [0] * (len(p) + len(q) - 1)
    for i, a in enumerate(p):
        for j, b in enumerate(q):
            r[i + j] ^= _gf_mul(a, b)
    return r


def _rs_generator(nsym: int) -> List[int]:
    g = [1]
    for i in range(nsym):
        g = _poly_mul(g, [1, _EXP[i]])
    return g


def _rs_compute(data: List[int], nsym: int) -> List[int]:
    g = _rs_generator(nsym)
    # Polynomial division: data * x^nsym mod g
    msg = data + [0] * nsym
    for i in range(len(data)):
        coef = msg[i]
        if coef != 0:
            for j in range(1, len(g)):
                msg[i + j] ^= _gf_mul(g[j], coef)
    return msg[len(data):]


# Version/ECC tables for versions 1-10 (byte mode).
# (total_data_codewords, ecc_codewords_per_block, num_blocks_group1, num_blocks_group2, data_cw_group1, data_cw_group2)
# Source: ISO/IEC 18004 / QR spec tables.
_TABLE = {
    # version: {ecc: (ec_per_block, g1_blocks, g1_data, g2_blocks, g2_data)}
    1:  {'L': (7, 1, 19, 0, 0),  'M': (10, 1, 16, 0, 0),  'Q': (13, 1, 13, 0, 0),  'H': (17, 1, 9, 0, 0)},
    2:  {'L': (10, 1, 34, 0, 0), 'M': (16, 1, 28, 0, 0),  'Q': (22, 1, 22, 0, 0),  'H': (28, 1, 16, 0, 0)},
    3:  {'L': (15, 1, 55, 0, 0), 'M': (26, 1, 44, 0, 0),  'Q': (18, 2, 17, 0, 0),  'H': (22, 2, 13, 0, 0)},
    4:  {'L': (20, 1, 80, 0, 0), 'M': (18, 2, 32, 0, 0),  'Q': (26, 2, 24, 0, 0),  'H': (16, 4, 9, 0, 0)},
    5:  {'L': (26, 1, 108, 0, 0),'M': (24, 2, 43, 0, 0),  'Q': (18, 2, 15, 2, 16), 'H': (22, 2, 11, 2, 12)},
    6:  {'L': (18, 2, 68, 0, 0), 'M': (16, 4, 27, 0, 0),  'Q': (24, 4, 19, 0, 0),  'H': (28, 4, 15, 0, 0)},
    7:  {'L': (20, 2, 78, 0, 0), 'M': (18, 4, 31, 0, 0),  'Q': (18, 2, 14, 4, 15), 'H': (26, 4, 13, 1, 14)},
    8:  {'L': (24, 2, 97, 0, 0), 'M': (22, 2, 38, 2, 39), 'Q': (22, 4, 18, 2, 19), 'H': (26, 4, 14, 2, 15)},
    9:  {'L': (30, 2, 116, 0, 0),'M': (22, 3, 36, 2, 37), 'Q': (20, 4, 16, 4, 17), 'H': (24, 4, 12, 4, 13)},
    10: {'L': (18, 2, 68, 2, 69),'M': (26, 4, 43, 1, 44), 'Q': (24, 6, 19, 2, 20), 'H': (28, 6, 15, 2, 16)},
}

# Alignment pattern center positions by version (version 1 has none).
_ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
}

# Character count indicator bit lengths for byte mode.
_CCI_BITS = {v: (8 if v <= 9 else 16) for v in range(1, 41)}

# Format info generator polynomial bits and mask.
_FMT_MASK = 0x5412
_FMT_GEN = 0x537


def _bch_encode(value: int, poly: int, msb: int) -> int:
    """BCH encode: value shifted left by (msb-bit length of poly -1), XORed with poly divisions."""
    poly_bits = poly.bit_length()
    v = value << (poly_bits - 1)
    for i in range(msb - 1, -1, -1):
        if v & (1 << (i + poly_bits - 1)):
            v ^= poly << i
    return v


def _format_bits(ecc: str, mask: int) -> int:
    ecc_map = {'L': 0b01, 'M': 0b00, 'Q': 0b11, 'H': 0b10}
    data = (ecc_map[ecc] << 3) | mask
    rem = _bch_encode(data, _FMT_GEN, 5)
    bits = ((data << 10) | rem) ^ _FMT_MASK
    return bits


def _version_bits(version: int) -> int:
    # BCH(18,6) with generator 0x1f25
    rem = _bch_encode(version, 0x1F25, 6)
    return (version << 12) | rem


def _total_data_codewords(version: int, ecc: str) -> int:
    ec_per_block, g1b, g1d, g2b, g2d = _TABLE[version][ecc]
    return g1b * g1d + g2b * g2d


def _encode_data(text: str, version: int, ecc: str) -> List[int]:
    data = text.encode('utf-8')
    total = _total_data_codewords(version, ecc)
    # Bit stream: mode(4)=0100 (byte) + count + data + terminator + pad
    bits: List[int] = []
    def put(value: int, length: int) -> None:
        for i in range(length - 1, -1, -1):
            bits.append((value >> i) & 1)
    put(0b0100, 4)
    put(len(data), _CCI_BITS[version])
    for b in data:
        put(b, 8)
    # Terminator
    cap = total * 8
    put(0, min(4, cap - len(bits)))
    # Pad to byte
    while len(bits) % 8:
        bits.append(0)
    # Pad bytes
    pad_bytes = [0xEC, 0x11]
    i = 0
    while len(bits) < cap:
        put(pad_bytes[i % 2], 8)
        i += 1
    codewords = []
    for i in range(0, cap, 8):
        v = 0
        for b in bits[i:i + 8]:
            v = (v << 1) | b
        codewords.append(v)
    return codewords


def _interleave(codewords: List[int], version: int, ecc: str) -> List[int]:
    ec_per_block, g1b, g1d, g2b, g2d = _TABLE[version][ecc]
    blocks: List[List[int]] = []
    ecc_blocks: List[List[int]] = []
    offset = 0
    for _ in range(g1b):
        block = codewords[offset:offset + g1d]
        offset += g1d
        blocks.append(block)
        ecc_blocks.append(_rs_compute(block, ec_per_block))
    for _ in range(g2b):
        block = codewords[offset:offset + g2d]
        offset += g2d
        blocks.append(block)
        ecc_blocks.append(_rs_compute(block, ec_per_block))
    # Interleave data
    result: List[int] = []
    max_data = max(len(b) for b in blocks)
    for i in range(max_data):
        for b in blocks:
            if i < len(b):
                result.append(b[i])
    for i in range(ec_per_block):
        for b in ecc_blocks:
            result.append(b[i])
    return result


def _empty_matrix(size: int):
    # None = unset, True/False = set module
    return [[None for _ in range(size)] for _ in range(size)]


def _set_module(m, r, c, val, reserved):
    if 0 <= r < len(m) and 0 <= c < len(m):
        m[r][c] = bool(val)
        reserved[r][c] = True


def _place_finder(m, reserved, row, col):
    for dr in range(-1, 8):
        for dc in range(-1, 8):
            r, c = row + dr, col + dc
            if not (0 <= r < len(m) and 0 <= c < len(m)):
                continue
            if 0 <= dr <= 6 and (dc in (0, 6)):
                dark = True
            elif 0 <= dc <= 6 and (dr in (0, 6)):
                dark = True
            elif 2 <= dr <= 4 and 2 <= dc <= 4:
                dark = True
            else:
                dark = False
            _set_module(m, r, c, dark, reserved)


def _place_alignment(m, reserved, center_r, center_c):
    for dr in range(-2, 3):
        for dc in range(-2, 3):
            r, c = center_r + dr, center_c + dc
            if not (0 <= r < len(m) and 0 <= c < len(m)):
                continue
            # Do not overwrite finder/timing/separator modules.
            if reserved[r][c]:
                continue
            dark = max(abs(dr), abs(dc)) != 1
            _set_module(m, r, c, dark, reserved)


def _place_timing(m, reserved):
    size = len(m)
    for i in range(8, size - 8):
        dark = i % 2 == 0
        if m[6][i] is None:
            _set_module(m, 6, i, dark, reserved)
        if m[i][6] is None:
            _set_module(m, i, 6, dark, reserved)


def _place_dark(m, reserved, version):
    _set_module(m, 4 * version + 9, 8, True, reserved)


def _reserve_format(m, reserved):
    size = len(m)
    for i in range(9):
        if i != 6:
            if m[8][i] is None:
                reserved[8][i] = True
            if m[i][8] is None:
                reserved[i][8] = True
    for i in range(8):
        col = size - 1 - i
        row = size - 1 - i
        if m[8][col] is None:
            reserved[8][col] = True
        if m[row][8] is None:
            reserved[row][8] = True
    # fixed area near top-right / bottom-left format
    reserved[8][8] = True


def _reserve_version(m, reserved, version):
    if version < 7:
        return
    size = len(m)
    for i in range(6):
        for j in range(3):
            reserved[i][size - 11 + j] = True
            reserved[size - 11 + j][i] = True


def _place_data(m, reserved, data: List[int]):
    size = len(m)
    bits: List[int] = []
    for byte in data:
        for i in range(7, -1, -1):
            bits.append((byte >> i) & 1)
    # Placement follows the QR spec / python-qrcode reference algorithm.
    bit_idx = 0
    row = size - 1
    row_dir = -1
    col = size - 1
    while col > 0:
        if col <= 6:
            col -= 1
        col_range = (col, col - 1)
        while True:
            for c in col_range:
                if 0 <= row < size and not reserved[row][c]:
                    m[row][c] = bool(bits[bit_idx]) if bit_idx < len(bits) else False
                    bit_idx += 1
            row += row_dir
            if row < 0 or row >= size:
                row -= row_dir
                row_dir = -row_dir
                break
        col -= 2


def _mask_func(mask: int, row: int, col: int) -> bool:
    if mask == 0: return (row + col) % 2 == 0
    if mask == 1: return row % 2 == 0
    if mask == 2: return col % 3 == 0
    if mask == 3: return (row + col) % 3 == 0
    if mask == 4: return ((row // 2) + (col // 3)) % 2 == 0
    if mask == 5: return ((row * col) % 2) + ((row * col) % 3) == 0
    if mask == 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 == 0
    if mask == 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 == 0
    return False


def _apply_mask(m, reserved, mask: int):
    size = len(m)
    out = [row[:] for row in m]
    for r in range(size):
        for c in range(size):
            if not reserved[r][c] and _mask_func(mask, r, c):
                out[r][c] = not out[r][c]
    return out


def _place_format(m, ecc: str, mask: int):
    size = len(m)
    bits = _format_bits(ecc, mask)
    # around top-left (bit 14..0)
    positions_a = [(8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8), (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8)]
    # split copy: bit 0 -> (size-1,8) ... bit 7 -> (8,size-8), bit 8 -> (8,size-7) ... bit 14 -> (8,size-1)
    positions_b = [(8, size - 1 - j) for j in range(8)] + [(size - 7 + j, 8) for j in range(7)]
    for i, (r, c) in enumerate(positions_a):
        m[r][c] = bool((bits >> (14 - i)) & 1)
    for i, (r, c) in enumerate(positions_b):
        m[r][c] = bool((bits >> i) & 1)


def _place_version(m, version: int):
    if version < 7:
        return
    size = len(m)
    bits = _version_bits(version)
    for i in range(18):
        bit = bool((bits >> i) & 1)
        r = i // 3
        c = i % 3 + size - 11
        m[r][c] = bit
        m[c][r] = bit


def _penalty(m) -> int:
    size = len(m)
    score = 0
    # Rule 1: runs of same color
    for r in range(size):
        run = 1
        for c in range(1, size):
            if m[r][c] == m[r][c - 1]:
                run += 1
                if run == 5:
                    score += 3
                elif run > 5:
                    score += 1
            else:
                run = 1
    for c in range(size):
        run = 1
        for r in range(1, size):
            if m[r][c] == m[r - 1][c]:
                run += 1
                if run == 5:
                    score += 3
                elif run > 5:
                    score += 1
            else:
                run = 1
    # Rule 2: 2x2 blocks
    for r in range(size - 1):
        for c in range(size - 1):
            v = m[r][c]
            if v == m[r][c + 1] == m[r + 1][c] == m[r + 1][c + 1]:
                score += 3
    # Rule 3: finder-like patterns
    pat1 = [True, False, True, True, True, False, True, False, False, False, False]
    pat2 = [False, False, False, False, True, False, True, True, True, False, True]
    for r in range(size):
        row = m[r]
        for c in range(size - 10):
            window = row[c:c + 11]
            if window == pat1 or window == pat2:
                score += 40
    for c in range(size):
        col = [m[r][c] for r in range(size)]
        for r in range(size - 10):
            window = col[r:r + 11]
            if window == pat1 or window == pat2:
                score += 40
    # Rule 4: dark ratio
    dark = sum(1 for r in range(size) for c in range(size) if m[r][c])
    total = size * size
    k = abs((dark * 100 // total) - 50) // 5
    score += k * 10
    return score


def _choose_version(text: str, ecc: str) -> int:
    data = text.encode('utf-8')
    for version in range(1, 11):
        cap = _total_data_codewords(version, ecc)
        # overhead: 4(mode) + cci + terminator up to 4 + padding
        cci = _CCI_BITS[version]
        bits_needed = 4 + cci + len(data) * 8
        if bits_needed <= cap * 8:
            return version
    raise ValueError(f"Text too long for QR versions 1-10 at ECC {ecc} ({len(data)} bytes)")


def qr_matrix(text: str, ecc: str = 'M') -> List[List[bool]]:
    """Return a QR module matrix (True = dark)."""
    if not isinstance(text, str) or not text:
        raise ValueError("text must be a non-empty string")
    ecc = ecc.upper()
    if ecc not in ('L', 'M', 'Q', 'H'):
        raise ValueError(f"unsupported ECC level: {ecc}")
    version = _choose_version(text, ecc)
    size = 21 + 4 * (version - 1)
    m = _empty_matrix(size)
    reserved = [[False] * size for _ in range(size)]

    # Finder patterns + separators
    _place_finder(m, reserved, 0, 0)
    _place_finder(m, reserved, 0, size - 7)
    _place_finder(m, reserved, size - 7, 0)

    # Timing
    _place_timing(m, reserved)

    # Alignment
    positions = _ALIGN[version]
    for r in positions:
        for c in positions:
            # Skip alignments whose center falls inside finder+separator zones.
            if (r <= 8 and c <= 8) or (r <= 8 and c >= size - 8) or (r >= size - 8 and c <= 8):
                continue
            _place_alignment(m, reserved, r, c)

    _place_dark(m, reserved, version)
    _reserve_format(m, reserved)
    _reserve_version(m, reserved, version)

    data = _interleave(_encode_data(text, version, ecc), version, ecc)
    _place_data(m, reserved, data)

    # Select best mask
    best_mask = 0
    best_score = None
    best = None
    for mask in range(8):
        trial = _apply_mask(m, reserved, mask)
        _place_format(trial, ecc, mask)
        _place_version(trial, version)
        # fill any remaining None as light
        for r in range(size):
            for c in range(size):
                if trial[r][c] is None:
                    trial[r][c] = False
        score = _penalty(trial)
        if best_score is None or score < best_score:
            best_score = score
            best_mask = mask
            best = trial
    assert best is not None
    return best


def qr_ascii(text: str, ecc: str = 'M', margin: int = 2) -> str:
    """Render QR as compact terminal text using Unicode half blocks."""
    m = qr_matrix(text, ecc)
    size = len(m)
    # add margin
    full: List[List[bool]] = []
    for _ in range(margin):
        full.append([False] * (size + margin * 2))
    for row in m:
        full.append([False] * margin + list(row) + [False] * margin)
    for _ in range(margin):
        full.append([False] * (size + margin * 2))
    # make even number of rows
    if len(full) % 2 == 1:
        full.append([False] * len(full[0]))
    lines: List[str] = []
    for r in range(0, len(full), 2):
        top = full[r]
        bottom = full[r + 1]
        line = []
        for c in range(len(top)):
            t, b = top[c], bottom[c]
            if t and b:
                line.append('█')
            elif t and not b:
                line.append('▀')
            elif not t and b:
                line.append('▄')
            else:
                line.append(' ')
        lines.append(''.join(line))
    return '\n'.join(lines)


def qr_pbm(text: str, ecc: str = 'M', margin: int = 4, scale: int = 4) -> str:
    """Render QR as a PBM (P1) image."""
    m = qr_matrix(text, ecc)
    size = len(m)
    dim = (size + margin * 2) * scale
    out = [f"P1\n{dim} {dim}"]
    for r in range(dim):
        mr = r // scale - margin
        row_bits = []
        for c in range(dim):
            mc = c // scale - margin
            dark = 0 <= mr < size and 0 <= mc < size and m[mr][mc]
            row_bits.append('1' if dark else '0')
        out.append(' '.join(row_bits))
    return '\n'.join(out) + '\n'


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Generate a QR code (stdlib only).')
    parser.add_argument('text', help='Text to encode')
    parser.add_argument('--ecc', default='M', choices=['L', 'M', 'Q', 'H'])
    parser.add_argument('--pbm', action='store_true', help='Output PBM (P1) instead of terminal ASCII')
    parser.add_argument('--margin', type=int, default=2)
    args = parser.parse_args(argv)
    if args.pbm:
        sys.stdout.write(qr_pbm(args.text, args.ecc, margin=max(1, args.margin)))
    else:
        print(qr_ascii(args.text, args.ecc, margin=max(0, args.margin)))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
