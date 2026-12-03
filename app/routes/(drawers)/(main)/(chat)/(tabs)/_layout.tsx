import React from 'react';
import { Tabs } from 'expo-router/tabs';
import { renderChatTabBar } from 'navigation';

// Chat and voice assistant, switched from the bar under the input bar. The
// header belongs to the chat stack around this navigator (see ../_layout).
//
// Only the voice tab fades. The chat cuts in and out at full opacity: liquid
// glass set up under a see-through screen never renders (see
// GlassVisibleOnFocus), and the chat comes back covering the voice tab anyway.
export default function ChatTabsLayout() {
  return (
    <Tabs tabBar={renderChatTabBar} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ animation: 'none' }} />
      <Tabs.Screen name="voice" options={{ animation: 'fade' }} />
    </Tabs>
  );
}
