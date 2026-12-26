import { theme, type ThemeConfig } from 'antd';
import type { Theme } from './theme';

/**
 * 一套主题的色值映射；与 src/styles/tokens.css 的 --admin-* 一一对应。
 * 这里是新颜色字面值唯一允许出现的 JS 位置（另一处是 tokens.css），
 * 供 antd ThemeConfig token 注入使用。
 */
interface AdminPalette {
  accent: string;
  accentHover: string;
  accentActive: string;
  accentStrong: string;
  accentSoft: string;
  onAccent: string;
  surface: string;
  surface2: string;
  surface3: string;
  text: string;
  text2: string;
  text3: string;
  line: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  error: string;
  errorSoft: string;
  mask: string;
  shadow: string;
  shadowLg: string;
}

const LIGHT: AdminPalette = {
  accent: '#F26B1D',
  accentHover: '#E45F13',
  accentActive: '#C2410C',
  accentStrong: '#C2410C',
  accentSoft: '#FFF0E4',
  onAccent: '#2A1404',
  surface: '#FFFFFF',
  surface2: '#F1F3F8',
  surface3: '#E8EBF2',
  text: '#1B1F26',
  text2: '#6A7381',
  text3: '#9AA2AE',
  line: '#E8ECF2',
  success: '#16A34A',
  successSoft: '#E6F6EC',
  warning: '#C2740B',
  warningSoft: '#FEF3D8',
  error: '#DC2626',
  errorSoft: '#FDECEC',
  mask: 'rgba(20, 30, 46, 0.28)',
  shadow: '0 10px 30px rgba(20, 30, 46, 0.06), 0 1px 2px rgba(20, 30, 46, 0.04)',
  shadowLg: '0 18px 46px rgba(20, 30, 46, 0.12)'
};

const DARK: AdminPalette = {
  accent: '#4C8DFF',
  accentHover: '#6A9EFF',
  accentActive: '#79A7FF',
  accentStrong: '#79A7FF',
  accentSoft: 'rgba(76, 141, 255, 0.16)',
  onAccent: '#FFFFFF',
  surface: '#22242A',
  surface2: '#2B2E36',
  surface3: '#353945',
  text: '#F2F4F8',
  text2: '#A7AEBC',
  text3: '#7A8290',
  line: 'rgba(255, 255, 255, 0.08)',
  success: '#34D399',
  successSoft: 'rgba(52, 211, 153, 0.14)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.14)',
  error: '#F87171',
  errorSoft: 'rgba(248, 113, 113, 0.14)',
  mask: 'rgba(0, 0, 0, 0.5)',
  shadow: '0 14px 36px rgba(0, 0, 0, 0.35)',
  shadowLg: '0 22px 60px rgba(0, 0, 0, 0.55)'
};

/**
 * 按浅色 / 深色生成 antd 主题配置：映射 --admin-* 令牌到 antd token，
 * 并保留 cssVar 模式减少运行时样式抖动。
 *
 * 注意：不在这里改 `colorTextLightSolid`；浅色主按钮的深色文字由 CSS 覆盖
 * `.ant-btn-primary` 实现（见 src/styles/themes.css），避免影响其他组件的实心反白文本。
 * @param mode 实际生效的主题档位
 */
export function buildAntdTheme(mode: Theme): ThemeConfig {
  const palette = mode === 'dark' ? DARK : LIGHT;
  return {
    algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
    cssVar: true,
    token: {
      colorPrimary: palette.accent,
      colorPrimaryHover: palette.accentHover,
      colorPrimaryActive: palette.accentActive,
      colorPrimaryBg: palette.accentSoft,
      colorPrimaryBorder: palette.accent,
      colorPrimaryText: palette.accentStrong,
      colorLink: palette.accentStrong,
      colorLinkHover: palette.accent,
      colorLinkActive: palette.accentActive,
      colorBgContainer: palette.surface,
      colorBgElevated: palette.surface,
      colorBgLayout: 'transparent',
      colorBgMask: palette.mask,
      colorText: palette.text,
      colorTextSecondary: palette.text2,
      colorTextTertiary: palette.text3,
      colorTextQuaternary: palette.text3,
      colorBorder: palette.line,
      colorBorderSecondary: palette.line,
      colorSplit: palette.line,
      colorFill: palette.surface2,
      colorFillSecondary: palette.surface2,
      colorFillTertiary: palette.surface2,
      colorFillQuaternary: palette.surface3,
      colorFillAlter: palette.surface2,
      colorSuccess: palette.success,
      colorSuccessBg: palette.successSoft,
      colorSuccessBorder: palette.success,
      colorWarning: palette.warning,
      colorWarningBg: palette.warningSoft,
      colorWarningBorder: palette.warning,
      colorError: palette.error,
      colorErrorBg: palette.errorSoft,
      colorErrorBorder: palette.error,
      colorInfo: palette.accent,
      colorInfoBg: palette.accentSoft,
      colorInfoBorder: palette.accent,
      borderRadius: 12,
      borderRadiusLG: 22,
      borderRadiusSM: 10,
      borderRadiusXS: 8,
      controlHeight: 38,
      boxShadow: palette.shadow,
      boxShadowSecondary: palette.shadowLg
    }
  };
}
