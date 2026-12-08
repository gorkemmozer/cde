// Ahen Project Center Tasarım Sistemi 2'nin Mantine teması (ADR 0031). Renk ve ölçüler token'lardan
// (`tokens.css`); bileşenler tek tek değil tema ile biçimlenir.
import { createTheme, type MantineColorsTuple } from '@mantine/core';

const ahen: MantineColorsTuple = [
  '#e4f0fa',
  '#c4dcf0',
  '#8fbbe0',
  '#5a99cf',
  '#1cade7',
  '#1565aa',
  '#0a5a9e',
  '#01437a',
  '#013563',
  '#012649',
];

export const apcTheme = createTheme({
  fontFamily: 'var(--font-sans)',
  fontFamilyMonospace: 'var(--font-mono)',
  primaryColor: 'ahen',
  // Açık temada lacivert (7), koyu temada camgöbeği (4): token `primary` ile aynı
  primaryShade: { light: 7, dark: 4 },
  colors: { ahen },
  defaultRadius: 'md',
  radius: { xs: '6px', sm: '6px', md: '8px', lg: '12px', xl: '14px' },
  fontSizes: { xs: '12px', sm: '13px', md: '14px', lg: '15px', xl: '18px' },
  lineHeights: { xs: '1.33', sm: '1.38', md: '1.43', lg: '1.47', xl: '1.44' },
  headings: {
    fontFamily: 'var(--font-sans)',
    fontWeight: '600',
    sizes: {
      h1: { fontSize: '24px', lineHeight: '32px' },
      h2: { fontSize: '18px', lineHeight: '26px' },
      h3: { fontSize: '15px', lineHeight: '22px' },
      h4: { fontSize: '14px', lineHeight: '20px' },
      h5: { fontSize: '13px', lineHeight: '18px' },
      h6: { fontSize: '12px', lineHeight: '16px' },
    },
  },
  focusRing: 'auto',
  components: {
    Button: { defaultProps: { radius: 'md' } },
    Tabs: { defaultProps: { variant: 'pills' } },
    // Büyük harf yok: Türkçede i → I yapar ve bağırır (ADR 0031)
    Badge: { defaultProps: { tt: 'none' }, styles: { root: { textTransform: 'none' } } },
    Table: { defaultProps: { verticalSpacing: 'sm' } },
  },
});
