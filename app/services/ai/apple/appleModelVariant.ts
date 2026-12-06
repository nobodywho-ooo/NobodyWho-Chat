import { Platform } from 'react-native';
import { log } from 'helpers';

// The app's own native module (modules/system-model-info), which asks
// Foundation Models which model backs SystemLanguageModel.default.
// @react-native-ai/apple doesn't expose that.

export type AppleModelVariantId = 'core3' | 'coreAdvanced3' | 'unknown';

export interface AppleModelVariant {
  id: AppleModelVariantId;
  displayName: string;
}

interface SystemModelInfoModule {
  appleModelVariant(): Promise<{ id: string; displayName: string } | null>;
}

// Parameters of each variant, from Apple's AFM 3 announcement. Core Advanced
// is sparse: 20B in all, 1–4B active per request.
const VARIANT_PARAMETERS_B: Record<
  Exclude<AppleModelVariantId, 'unknown'>,
  number
> = {
  core3: 3,
  coreAdvanced3: 20,
};

// iOS 26 has a single on-device model, the ~3B one, and no variant API.
const PRE_VARIANT_PARAMETERS_B = 3;
const FIRST_VARIANT_IOS = 27;

let cached: SystemModelInfoModule | null | undefined;

const nativeModule = (): SystemModelInfoModule | null => {
  if (cached !== undefined) {
    return cached;
  }

  if (Platform.OS !== 'ios') {
    cached = null;
    return cached;
  }

  try {
    // Required lazily: only iOS has the module, and only this call needs expo.
    const { requireOptionalNativeModule } =
      require('expo') as typeof import('expo');
    cached =
      requireOptionalNativeModule<SystemModelInfoModule>('SystemModelInfo');
  } catch (error) {
    log('appleModelVariant: SystemModelInfo module not available', error);
    cached = null;
  }

  return cached;
};

const iosMajorVersion = (): number =>
  Number.parseInt(String(Platform.Version), 10);

const isVariantId = (id: string): id is AppleModelVariantId =>
  id === 'core3' || id === 'coreAdvanced3' || id === 'unknown';

export const getAppleModelVariant = async (): Promise<
  AppleModelVariant | undefined
> => {
  const native = nativeModule();

  if (!native) {
    return undefined;
  }

  try {
    const variant = await native.appleModelVariant();

    if (!variant) {
      return undefined;
    }

    return {
      id: isVariantId(variant.id) ? variant.id : 'unknown',
      displayName: variant.displayName,
    };
  } catch (error) {
    log('getAppleModelVariant failed', error);
    return undefined;
  }
};

const MAX_PARAMETERS_B_WITHOUT_TOOLS = 3;

export const appleModelSupportsToolCalling = (
  parameterCountBillions: number,
): boolean => parameterCountBillions > MAX_PARAMETERS_B_WITHOUT_TOOLS;

// The system model's size in billions of parameters, or 0 when unknown (which
// hides the label). Only iOS 27+ names the variant; before that there is just
// the ~3B model. An iOS 27 device that couldn't say stays unknown rather than
// guessing between 3B and 20B.
export const appleParameterCountBillions = (
  variant: AppleModelVariant | undefined,
): number => {
  if (variant && variant.id !== 'unknown') {
    return VARIANT_PARAMETERS_B[variant.id];
  }

  if (!variant && iosMajorVersion() < FIRST_VARIANT_IOS) {
    return PRE_VARIANT_PARAMETERS_B;
  }

  return 0;
};
