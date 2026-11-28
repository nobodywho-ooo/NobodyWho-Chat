import { createContext, useContext } from 'react';

export interface OnboardingFinishOptions {
  unseen?: boolean;
}

// Ends onboarding: the root layout swaps the onboarding routes for the app's,
// and remembers onboarding as seen unless told `unseen`. Call it from a press
// handler as `() => onFinish()`, never pass it as one: the press event would
// arrive as the options.
export type OnboardingFinish = (options?: OnboardingFinishOptions) => void;

export const OnboardingFinishContext = createContext<OnboardingFinish>(
  () => undefined,
);

export const useOnboardingFinish = () => useContext(OnboardingFinishContext);
