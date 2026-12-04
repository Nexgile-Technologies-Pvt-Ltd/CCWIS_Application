import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ScrollView, Text } from 'react-native';
import { NavigationContext } from 'expo-router/react-navigation';
import type { ContextType } from 'react';
import { ScrollRestorationProvider } from '@/ui/components/RestorableScrollView';
import { Screen } from '@/ui/components/Screen';

function page(scrollKey?: string, topKey?: string) {
  return (
    <ScrollRestorationProvider>
      {scrollKey ? <Screen scrollKey={scrollKey} topKey={topKey}><Text>Case details</Text></Screen> : null}
    </ScrollRestorationProvider>
  );
}

const scroller = () => screen.container.queryAll((node) => node.type === 'RCTScrollView')[0]!;
const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
const offset = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });

beforeEach(() => jest.clearAllMocks());

it('restores a screen after going back and ignores scroll events while it is hidden', async () => {
  let focused = true;
  const listeners = new Map<string, () => void>();
  const navigation = {
    isFocused: () => focused,
    addListener: (event: string, listener: () => void) => {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    },
  } as unknown as ContextType<typeof NavigationContext>;

  await render(<NavigationContext value={navigation}><Screen><Text>My Day</Text></Screen></NavigationContext>);
  await fireEvent(scroller(), 'layout', { nativeEvent: { layout: { height: 600 } } });
  await fireEvent(scroller(), 'contentSizeChange', 320, 1500);
  await fireEvent.scroll(scroller(), offset(540));
  await act(() => {
    focused = false;
    listeners.get('blur')!();
  });
  await fireEvent.scroll(scroller(), offset(0));
  expect(scrollTo).not.toHaveBeenCalled();

  await act(() => {
    focused = true;
    listeners.get('focus')!();
  });
  expect(scrollTo).toHaveBeenCalledWith({ y: 540, animated: false });
});

it('restores a reopened case after layout and keeps other cases at the top', async () => {
  const view = await render(page('case:a'));
  await fireEvent.scroll(scroller(), offset(540));
  await view.rerender(page());
  await view.rerender(page('case:b'));
  await fireEvent(scroller(), 'layout', { nativeEvent: { layout: { height: 600 } } });
  await fireEvent(scroller(), 'contentSizeChange', 320, 1500);
  expect(scrollTo).not.toHaveBeenCalled();

  await view.rerender(page('case:a'));
  await fireEvent.scroll(scroller(), offset(0));
  await fireEvent(scroller(), 'contentSizeChange', 320, 1500);
  expect(scrollTo).not.toHaveBeenCalled();
  await fireEvent(scroller(), 'layout', { nativeEvent: { layout: { height: 600 } } });
  expect(scrollTo).toHaveBeenCalledWith({ y: 540, animated: false });
});

it('still resets to the top when a form becomes a submitted note', async () => {
  const view = await render(page('visit:a', 'form'));
  await fireEvent.scroll(scroller(), offset(540));
  await view.rerender(page('visit:a', 'note'));
  expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });

  await view.rerender(page());
  await view.rerender(page('visit:a', 'note'));
  await fireEvent(scroller(), 'layout', { nativeEvent: { layout: { height: 600 } } });
  await fireEvent(scroller(), 'contentSizeChange', 320, 1500);
  expect(scrollTo).toHaveBeenCalledTimes(1);
});
