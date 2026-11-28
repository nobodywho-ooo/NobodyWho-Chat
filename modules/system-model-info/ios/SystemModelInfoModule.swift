import ExpoModulesCore
#if canImport(FoundationModels)
import FoundationModels
#endif

// Which model backs SystemLanguageModel.default. Foundation Models has no
// parameter count, but from iOS 27 it names the variant: AFM 3 Core (3B dense)
// or, on Apple's most capable hardware, AFM 3 Core Advanced (20B sparse).
// @react-native-ai/apple doesn't expose it, hence this module.
public final class SystemModelInfoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SystemModelInfo")

    // { id: "core3" | "coreAdvanced3" | "unknown", displayName }, or nil where
    // the OS doesn't name a variant (before iOS 27, or an SDK without it).
    AsyncFunction("appleModelVariant") { () -> [String: String]? in
      #if canImport(FoundationModels) && compiler(>=6.4)
      if #available(iOS 27.0, *) {
        let variant = SystemLanguageModel.default.variant
        let id: String
        if variant == .core3 {
          id = "core3"
        } else if variant == .coreAdvanced3 {
          id = "coreAdvanced3"
        } else {
          id = "unknown"
        }
        return ["id": id, "displayName": variant.displayName]
      }
      #endif
      return nil
    }
  }
}
