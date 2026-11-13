import RNMaskedView, { type MaskedViewProps } from '@react-native-masked-view/masked-view';
import type { ComponentType } from 'react';
import { Text, View, type StyleProp, type TextStyle } from 'react-native';

// The library's class typings predate React 19's JSX types.
const MaskedView = RNMaskedView as unknown as ComponentType<MaskedViewProps>;

type Props = {
  children: string;
  style: StyleProp<TextStyle>;
  /** Any CSS `linear-gradient(...)` string. */
  gradient: string;
};

export function GradientText({ children, style, gradient }: Props) {
  return (
    <MaskedView maskElement={<Text style={style}>{children}</Text>}>
      <View style={{ backgroundImage: gradient }}>
        <Text style={[style, { opacity: 0 }]}>{children}</Text>
      </View>
    </MaskedView>
  );
}
