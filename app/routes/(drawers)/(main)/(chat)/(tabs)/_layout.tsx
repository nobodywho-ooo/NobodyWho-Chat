import React from 'react';
import { Tabs } from 'expo-router/tabs';
import { SharedGlowProvider } from 'components';
import { renderChatTabBar } from 'navigation';

// Chat and voice assistant, switched from the bar under the input bar. The
// header belongs to the chat stack around this navigator (see ../_layout).
//
// Tabs switch instantly, like a native tab bar, and must stay that way: a
// scene transition fades the screen through opacity, and liquid glass set up
// under a see-through ancestor never renders, even once it is opaque again.
// At full opacity, @callstack/liquid-glass sets the glass up again by itself
// each time a tab's views are put back in the window.
//
// Both tabs draw the voice assistant's glow from the same drift and opacity,
// so it stays put as they switch.
export default function ChatTabsLayout() {
  return (
    <SharedGlowProvider>
      <Tabs
        tabBar={renderChatTabBar}
        screenOptions={{ headerShown: false, animation: 'none' }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="voice" />
      </Tabs>
    </SharedGlowProvider>
  );
}
