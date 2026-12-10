import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { Typography as Text, palette } from '@/components/brand';

const SIZE = 25;

/**
 * PLACEHOLDER QR artwork for demo builds. It is deliberately NOT a scannable payment code: a made-up UPI
 * address could belong to a real person, so the demo never shows a payable QR.
 * When the wallet partner is connected, render the partner's UPI QR string instead (for example with
 * react-native-qrcode-svg, which builds on the react-native-svg package already in the app).
 */
export function DemoQr({ seedText, size = 208 }: { seedText: string; size?: number }) {
  const cells = useMemo(() => {
    let state = 2166136261;
    for (let index = 0; index < seedText.length; index += 1) state = Math.imul(state ^ seedText.charCodeAt(index), 16777619);
    const random = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
    const finder = (row: number, col: number) => {
      for (const [top, left] of [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]]) {
        const r = row - top;
        const c = col - left;
        if (r >= -1 && r <= 7 && c >= -1 && c <= 7) {
          if (r < 0 || r > 6 || c < 0 || c > 6) return 0; // white separator
          const ring = Math.min(r, c, 6 - r, 6 - c);
          return ring === 1 ? 0 : 1;
        }
      }
      return -1;
    };
    const filled: [number, number][] = [];
    for (let row = 0; row < SIZE; row += 1) {
      for (let col = 0; col < SIZE; col += 1) {
        const fixed = finder(row, col);
        if (fixed === 1 || (fixed === -1 && random() > 0.52)) filled.push([row, col]);
      }
    }
    return filled;
  }, [seedText]);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Demo QR code. This is sample artwork, not a payment code."
      style={{ width: size, height: size, alignSelf: 'center' }}
    >
      <Svg width={size} height={size} viewBox={`-1 -1 ${SIZE + 2} ${SIZE + 2}`}>
        <Rect x={-1} y={-1} width={SIZE + 2} height={SIZE + 2} fill="#fff" />
        {cells.map(([row, col]) => (
          <Rect key={`${row}-${col}`} x={col} y={row} width={1.02} height={1.02} fill={palette.navy} />
        ))}
      </Svg>
      <View style={{ position: 'absolute', left: 0, right: 0, top: size / 2 - 26, alignItems: 'center' }}>
        <View style={{ backgroundColor: '#FFF6E5', borderColor: '#E9B65C', borderWidth: 2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center' }}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: '#7A4A00', letterSpacing: 1 }}>DEMO QR</Text>
          <Text style={{ fontSize: 10, color: '#7A4A00' }}>Not a payment code</Text>
        </View>
      </View>
    </View>
  );
}
