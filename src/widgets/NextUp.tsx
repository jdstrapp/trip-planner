// The Home Screen widget "Next up" (V3.4), medium size: the next thing with its time, and tonight's
// hotel. iOS draws it from this function alone, outside the app: no hooks, no other modules and
// nothing defined outside it. What it shows is worked out in src/domain/widget.ts.
import { Divider, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, frame, lineLimit, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

// A relative path: iOS also builds this file on its own, for the widget gallery, without the app's aliases.
import { EMPTY_WIDGET, type WidgetProps } from '../domain/widget';

const NextUp = (props: WidgetProps, env: WidgetEnvironment) => {
  'widget';
  // The app's Clear Blue colours, by day and by night.
  const dark = env.colorScheme === 'dark';
  const ink = dark ? '#F2F5F8' : '#0E1621';
  const sub = dark ? '#A3AEBD' : '#4A5567';
  const blue = dark ? '#5AB0FF' : '#0A66C2';
  const panel = dark ? '#161B23' : '#FFFFFF';
  const wide = frame({ maxWidth: 10000, alignment: 'leading' });
  return (
    <VStack alignment="leading" spacing={8} modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }), containerBackground(panel, 'widget'), widgetURL(props.url)]}>
      <HStack spacing={10}>
        <Link destination={props.url}>
          <VStack alignment="leading" spacing={2} modifiers={[wide]}>
            <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(blue), lineLimit(1)]}>{props.when}</Text>
            <Text modifiers={[font({ size: 18, weight: 'bold' }), foregroundStyle(ink), lineLimit(2)]}>{props.name}</Text>
            {props.detail ? <Text modifiers={[font({ size: 13 }), foregroundStyle(sub), lineLimit(1)]}>{props.detail}</Text> : null}
          </VStack>
        </Link>
        {props.goUrl ? (
          <Link destination={props.goUrl}>
            <Image systemName="arrow.triangle.turn.up.right.diamond.fill" size={32} color={blue} modifiers={[padding({ all: 6 })]} />
          </Link>
        ) : null}
      </HStack>
      <Spacer />
      {props.hotel ? <Divider /> : null}
      {props.hotel ? (
        <Link destination={props.hotelUrl}>
          <HStack spacing={8} modifiers={[wide]}>
            <Image systemName="bed.double.fill" size={15} color={sub} />
            <VStack alignment="leading" spacing={0}>
              <Text modifiers={[font({ size: 10, weight: 'bold' }), foregroundStyle(sub), lineLimit(1)]}>{props.hotelLabel}</Text>
              <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(ink), lineLimit(1)]}>{props.hotel}</Text>
            </VStack>
          </HStack>
        </Link>
      ) : null}
    </VStack>
  );
};

export default createWidget('NextUp', NextUp, EMPTY_WIDGET);
