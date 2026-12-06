import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo } from 'react';
import { useForegroundProbe } from '@/hooks/useForegroundProbe';
import { LiveChatHeader } from '@/components/ChatHeader';
import SessionDetailScreen from '@/components/SessionDetailScreen';
import { useTheme } from '@/theme/ThemeProvider';
import { useGatewayStore } from '@/store/gateway';
import ChatScreen from './ChatScreen';
import PairingScreen from './PairingScreen';
import SessionsScreen from './SessionsScreen';
import AnalyticsScreen from './AnalyticsScreen';
import SettingsScreen from './SettingsScreen';
import AppearanceScreen from './settings/AppearanceScreen';
import GatewayScreen from './settings/GatewayScreen';

// Stack types live in navigation-types.ts (re-exported) so screens can import
// the TYPE without a runtime import chain into this file (victory-native ESM).
// Stack reset actions live in navigation-actions.ts - screens VALUE-import
// from there, never from here (same Jest-CJS reason).
import type { RootStackParamList, MainTabParamList } from './navigation-types';

export type { RootStackParamList, MainTabParamList } from './navigation-types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

export function RootNavigator() {
  useForegroundProbe();
  const hasGateway = useGatewayStore((s) => s.gateways.length > 0);
  const { tokens } = useTheme();

  const navTheme = useMemo(
    () => ({
      ...DefaultTheme,
      colors: {
        ...DefaultTheme.colors,
        background: tokens.background,
        card: tokens.card,
        text: tokens.text,
        border: tokens.border,
        primary: tokens.accent,
        notification: tokens.warning,
      },
    }),
    [tokens],
  );

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        // All screens stay registered; the entry point is the only thing
        // gating on pairing state. Pairing navigates home via goHome() reset -
        // so back-gesture never resurrects a stale Pairing route behind Main.
        initialRouteName={hasGateway ? 'Main' : 'Pairing'}
      >
        <Stack.Screen name="Pairing" component={PairingScreen} />
        <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen
          name="Chat"
          component={ChatScreen}
          options={({ route }) => ({
            // Phase 5 S5.5: per-session cost in the chat header (KR-19)
            headerTitle: () => (
              <LiveChatHeader
                sessionId={(route.params as { sessionId: string }).sessionId}
                gatewayId={(route.params as { gatewayId: string }).gatewayId}
              />
            ),
          })}
        />
        <Stack.Screen
          name="SessionDetail"
          component={SessionDetailScreen}
          options={{ title: 'Session Detail' }}
        />
        {/* Settings sub-pages — pushed over Main so the tab bar stays put.
            headerShown: false — they render the shared ScreenHeader (with
            back chevron); the native header would double-stack a title. */}
        <Stack.Screen name="SettingsAppearance" component={AppearanceScreen} options={{ headerShown: false }} />
        <Stack.Screen name="SettingsGateway" component={GatewayScreen} options={{ headerShown: false }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function MainTabs() {
  const { tokens } = useTheme();
  type IonName = React.ComponentProps<typeof Ionicons>['name'];
  const tabIcon = (active: IonName, inactive: IonName) =>
    function TabIcon({ focused, color, size }: { focused: boolean; color: string; size: number }) {
      return <Ionicons name={focused ? active : inactive} size={size} color={color} />;
    };

  return (
    <Tab.Navigator
      screenOptions={{
        // Inactive tint = theme muted; active tint = theme accent (set via
        // tabBarActiveTintColor below). Outline glyph when inactive, filled
        // when active.
        tabBarActiveTintColor: tokens.accent,
        tabBarInactiveTintColor: tokens.muted,
        tabBarStyle: { backgroundColor: tokens.card, borderTopColor: tokens.border },
        headerShown: false,
      }}
    >
      <Tab.Screen
        name="Sessions"
        component={SessionsScreen}
        options={{ tabBarIcon: tabIcon('chatbubbles', 'chatbubbles-outline') }}
      />
      <Tab.Screen
        name="Analytics"
        component={AnalyticsScreen}
        options={{ tabBarIcon: tabIcon('bar-chart', 'bar-chart-outline') }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ tabBarIcon: tabIcon('settings', 'settings-outline') }}
      />
    </Tab.Navigator>
  );
}
