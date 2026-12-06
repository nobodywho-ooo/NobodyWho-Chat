import React from 'react';
import { Tabs } from 'expo-router/tabs';
import { SharedGlowProvider } from 'components';
import { renderChatTabBar } from 'navigation';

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
