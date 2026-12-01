import { createContext, useContext } from 'react';

export interface OnboardingFinishOptions {
  unseen?: boolean;
}

export type OnboardingFinish = (options?: OnboardingFinishOptions) => void;

export const OnboardingFinishContext = createContext<OnboardingFinish>(
  () => undefined,
);

export const useOnboardingFinish = () => useContext(OnboardingFinishContext);
