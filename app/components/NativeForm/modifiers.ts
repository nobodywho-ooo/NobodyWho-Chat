import { createModifier } from '@expo/ui/swift-ui/modifiers';

// SwiftUI's scrollEdgeEffectHidden(_:for:) (iOS 26), which @expo/ui lacks:
// registered natively by the app's own module, modules/swiftui-modifiers. It
// hides the system's frosted edge where a Form meets the native header, as
// GlassScrollEdge draws the app's own. No effect before iOS 26.
export const scrollEdgeEffectHidden = (
  edges: 'top' | 'bottom' | 'all' = 'top',
) => createModifier('scrollEdgeEffectHidden', { edges });
