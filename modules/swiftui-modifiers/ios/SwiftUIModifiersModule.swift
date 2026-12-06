import ExpoModulesCore
import ExpoUI
import SwiftUI

// Registers SwiftUI modifiers @expo/ui doesn't have, so `modifiers` arrays can
// use them through createModifier (see app/components/NativeForm/modifiers.ts).
public final class SwiftUIModifiersModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SwiftUIModifiers")

    // Before any view renders, as with expo-widgets' own modifiers.
    OnCreate {
      ViewModifierRegistry.register("scrollEdgeEffectHidden") { params, appContext, _ in
        return try ScrollEdgeEffectHiddenModifier(from: params, appContext: appContext)
      }
    }

    OnDestroy {
      ViewModifierRegistry.unregister("scrollEdgeEffectHidden")
    }
  }
}

internal enum ScrollEdgeEffectHiddenEdges: String, Enumerable {
  case top
  case bottom
  case all
}

// iOS 26 puts a frosted scroll edge effect where a scroll view meets a bar. The
// app draws its own (GlassScrollEdge), so a SwiftUI Form under a native header
// hides the system one, as ReactScrollEdgeEffects does for React Native scroll
// views (ios/reffen/AppDelegate.swift). Nothing to hide before iOS 26.
internal struct ScrollEdgeEffectHiddenModifier: ViewModifier, Record {
  @Field var edges: ScrollEdgeEffectHiddenEdges = .top

  func body(content: Content) -> some View {
#if compiler(>=6.2) && !os(tvOS) && !os(macOS) // Xcode 26
    if #available(iOS 26.0, *) {
      content.scrollEdgeEffectHidden(true, for: edgeSet)
    } else {
      content
    }
#else
    content
#endif
  }

  private var edgeSet: Edge.Set {
    switch edges {
    case .top: return .top
    case .bottom: return .bottom
    case .all: return .all
    }
  }
}
