import { resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'

const FONTS_DIR = resolve(__dirname, 'fonts')
const FONT_FILES = [
  resolve(FONTS_DIR, 'LiberationSans-Regular.ttf'),
  resolve(FONTS_DIR, 'LiberationSans-Bold.ttf'),
]

export function renderSvgToPng(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: 'Liberation Sans',
    },
  })
  return Buffer.from(resvg.render().asPng())
}
