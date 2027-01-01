// The widget "Next up" (V3.4): medium on the Home Screen, and a small one for the Lock Screen
// (change request 88). The next thing with its time and when to leave, tonight's hotel, marks for
// alerts and a new briefing, and buttons to What's here? and a new journal entry. iOS draws it from
// this function alone, outside the app: no hooks, no other modules and nothing defined outside it.
// What it shows is worked out in src/domain/widget.ts.
import { Divider, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, fixedSize, font, foregroundStyle, frame, lineLimit, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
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
  const amber = dark ? '#FFB020' : '#8A5300';
  const red = dark ? '#FF6B6B' : '#A11F1F';
  const panel = dark ? '#161B23' : '#FFFFFF';
  const wide = frame({ maxWidth: 10000, alignment: 'leading' });

  // Lock Screen, the line above the clock: iOS allows one icon and one text.
  if (env.widgetFamily === 'accessoryInline') {
    return (
      <HStack modifiers={[containerBackground(panel, 'widget'), widgetURL(props.url)]}>
        <Image systemName={props.alerts ? 'exclamationmark.triangle.fill' : 'mappin.and.ellipse'} />
        <Text>{`${props.when} ${props.name}`}</Text>
      </HStack>
    );
  }
  // Lock Screen, below the clock. iOS chooses the colours, and a tap anywhere opens one thing.
  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'leading' }), containerBackground(panel, 'widget'), widgetURL(props.url)]}>
        <HStack spacing={4}>
          <Text modifiers={[font({ size: 12, weight: 'bold' }), lineLimit(1)]}>{props.when}</Text>
          {props.alerts ? <Image systemName="exclamationmark.triangle.fill" size={11} /> : null}
          {props.briefing ? <Image systemName="newspaper.fill" size={11} /> : null}
        </HStack>
        <Text modifiers={[font({ size: 15, weight: 'bold' }), lineLimit(1)]}>{props.name}</Text>
        <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{props.leave || props.detail || props.hotel}</Text>
      </VStack>
    );
  }

  return (
    <VStack alignment="leading" spacing={4} modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }), containerBackground(panel, 'widget'), widgetURL(props.url)]}>
      <HStack spacing={8}>
        <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(blue), lineLimit(1), wide]}>{props.when}</Text>
        {props.alerts || props.briefing ? (
          <Link destination={props.alertsUrl}>
            <HStack spacing={8}>
              {props.alerts ? <Image systemName="exclamationmark.triangle.fill" size={17} color={red} /> : null}
              {props.alerts > 1 ? <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(red)]}>{String(props.alerts)}</Text> : null}
              {props.briefing ? <Image systemName="newspaper.fill" size={17} color={blue} /> : null}
            </HStack>
          </Link>
        ) : null}
      </HStack>
      <HStack spacing={10}>
        <Link destination={props.url}>
          <VStack alignment="leading" spacing={2} modifiers={[wide]}>
            <Text modifiers={[font({ size: 18, weight: 'bold' }), foregroundStyle(ink), lineLimit(props.leave || props.detail ? 1 : 2)]}>{props.name}</Text>
            {props.leave ? (
              <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(amber), lineLimit(1)]}>{props.leave}</Text>
            ) : props.detail ? (
              <Text modifiers={[font({ size: 13 }), foregroundStyle(sub), lineLimit(1)]}>{props.detail}</Text>
            ) : null}
          </VStack>
        </Link>
        {props.goUrl ? (
          <Link destination={props.goUrl}>
            <VStack spacing={1} modifiers={[padding({ horizontal: 4 })]}>
              <Image systemName="arrow.triangle.turn.up.right.diamond.fill" size={27} color={blue} />
              <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(blue), lineLimit(1), fixedSize()]}>Directions</Text>
            </VStack>
          </Link>
        ) : null}
      </HStack>
      <Spacer />
      {props.hereUrl ? <Divider /> : null}
      {props.hereUrl ? (
        <HStack spacing={10}>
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
          ) : (
            <Spacer />
          )}
          <Link destination={props.hereUrl}>
            <VStack spacing={2} modifiers={[padding({ horizontal: 4 })]}>
              <Image systemName="camera.viewfinder" size={18} color={blue} />
              <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(blue), lineLimit(1), fixedSize()]}>What’s here?</Text>
            </VStack>
          </Link>
          {props.journalUrl ? (
            <Link destination={props.journalUrl}>
              <VStack spacing={2} modifiers={[padding({ horizontal: 4 })]}>
                <Image systemName="book.closed" size={18} color={blue} />
                <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(blue), lineLimit(1), fixedSize()]}>Journal</Text>
              </VStack>
            </Link>
          ) : null}
        </HStack>
      ) : null}
    </VStack>
  );
};

export default createWidget('NextUp', NextUp, EMPTY_WIDGET);
