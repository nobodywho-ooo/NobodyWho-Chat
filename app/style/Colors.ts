import { Theme } from '../types/Theme.types';

export type NWColors = {
  ctaContentPrimary: string;
  ctaSurfacePrimary: string;
  ctaSurfacePrimaryDisabled: string;
  ctaContentSecondary: string;
  ctaSurfaceSecondary: string;
  ctaContentOutline: string;
  ctaSurfaceOutline: string;
  ctaBorderOutline: string;
  surface: string;
  surfaceSecondary: string;
  surfaceMuted: string;
  surfaceSelectable: string;
  onSurface: string;
  onSurfaceVariant: string;
  onSurfaceDisabled: string;
  surfaceContainer: string;
  surfaceRaised: string;
  primary: string;
  secondary: string;
  tertiary: string;
  dangerSurface: string;
  dangerContent: string;
  successSurface: string;
  successContent: string;
  warningSurface: string;
  warningContent: string;
  border: string;
  borderFocused: string;
  borderSecondary: string;
  shadow: string;
  tabBarActive: string;
  tabBarInactive: string;
  edgeGlowBody: string;
  edgeGlowHaze: string;
  edgeGlowCore: string;
  brandGradientStart: string;
  brandGradientEnd: string;
};

export const lightColors: NWColors = {
  ctaContentPrimary: '#FFFFFF',
  ctaSurfacePrimary: '#b44618',
  ctaSurfacePrimaryDisabled: '#e5bdaf',
  ctaContentSecondary: '#FFFFFF',
  ctaSurfaceSecondary: '#000000',
  ctaContentOutline: '#000000',
  ctaSurfaceOutline: 'transparent',
  ctaBorderOutline: '#9f9f9f',
  surface: '#FFFFFF',
  surfaceSecondary: '#f7f7f7',
  surfaceMuted: '#f7f7f7',
  surfaceSelectable: '#f7f7f7',
  onSurface: '#000000',
  onSurfaceVariant: '#7c7c7c',
  onSurfaceDisabled: '#c1c1c1',
  surfaceContainer: '#ebebeb',
  surfaceRaised: '#FFFFFF',
  primary: '#b44618',
  secondary: '#e27426',
  tertiary: '#f2a02e',
  dangerSurface: '#f9342a',
  dangerContent: '#FFFFFF',
  successSurface: '#2ec728',
  successContent: '#FFFFFF',
  warningSurface: 'rgba(230, 184, 0, 0.15)',
  warningContent: '#e6b800',
  border: '#e1e1e1',
  borderFocused: '#c1c1c1',
  borderSecondary: '#acacac',
  shadow: 'rgba(44, 44, 44, 0.24)',
  tabBarActive: '#b44618',
  tabBarInactive: '#828282',
  edgeGlowBody: '#DFB8A4',
  edgeGlowHaze: '#EDDED4',
  edgeGlowCore: '#CF8B6E',
  brandGradientStart: '#843616',
  brandGradientEnd: '#3D0F11',
};

export const darkColors: NWColors = {
  ctaContentPrimary: '#FFFFFF',
  ctaSurfacePrimary: '#b44618',
  ctaSurfacePrimaryDisabled: '#392f2b',
  ctaContentSecondary: '#000000',
  ctaSurfaceSecondary: '#FFFFFF',
  ctaContentOutline: '#FFFFFF',
  ctaSurfaceOutline: 'transparent',
  ctaBorderOutline: '#cacaca',
  surface: '#121212',
  surfaceSecondary: '#000000',
  surfaceMuted: '#2d2d2d',
  surfaceSelectable: '#2d2d2d',
  onSurface: '#FFFFFF',
  onSurfaceVariant: '#d8d8d8',
  onSurfaceDisabled: '#8d8d8d',
  surfaceContainer: '#3c3c3c',
  surfaceRaised: '#1c1c1e',
  primary: '#b44618',
  secondary: '#e27426',
  tertiary: '#f2a02e',
  dangerSurface: '#f9342a',
  dangerContent: '#FFFFFF',
  successSurface: '#2ec728',
  successContent: '#FFFFFF',
  warningSurface: 'rgba(230, 184, 0, 0.15)',
  warningContent: '#e6b800',
  border: '#404040',
  borderFocused: '#8d8d8d',
  borderSecondary: '#838383',
  shadow: 'rgba(43, 43, 43, 0.48)',
  tabBarActive: '#b44618',
  tabBarInactive: '#9e9e9e',
  edgeGlowBody: '#643C2B',
  edgeGlowHaze: '#775440',
  edgeGlowCore: '#BF6640',
  brandGradientStart: '#b44618',
  brandGradientEnd: '#F5E1D9',
};

export const getColors = (theme: Theme): NWColors => {
  return theme === 'light' ? lightColors : darkColors;
};
