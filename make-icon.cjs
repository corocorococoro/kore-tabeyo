// Optional asset build: npm install --no-save sharp && node make-icon.cjs
// The mint speech bubble and both yolks share one vector master.
// All edges are drawn as pixel steps so they stay crisp on small screens.
const sharp = require('sharp')
const fs = require('node:fs')
const mint = '#a4dfcd'
const path = (color, d) => '<path fill="' + color + '" d="' + d + '"/>'
const ink = '#512204'
const white = path(
  '#fffefe',
  'M348 135H451V152H510V135H614V152H645V172H670V201H689V237H706V324H689V357H671V382H645V401H615V418H408V432H388V447H364V462H336V478H314V442H331V401H313V382H288V357H270V324H253V237H270V201H288V174H315V153H348Z',
)
function yolk(offset, smilingEyes) {
  return (
    '<g transform="translate(' +
    offset +
    ' 0)">' +
    [
      path(
        '#ffda67',
        'M353 191H429V206H449V225H463V245H476V317H463V335H448V350H429V365H353V350H331V335H314V317H300V245H314V226H331V206H353Z',
      ),
      path(
        '#ffa653',
        'M353 351H429V365H353Z M331 338H353V351H331Z M314 325H331V336H314Z M429 338H448V351H429Z M448 325H463V336H448Z M463 310H476V317H463Z',
      ),
      path('#fff3be', 'M352 210H371V230H356V242H337V221H352Z'),
      path('#ff7e85', 'M321 294H346V317H321Z M435 294H460V317H435Z'),
      path(
        ink,
        smilingEyes
          ? 'M328 282V267H337V257H365V267H375V282H365V271H358V268H345V271H338V282Z M404 282V267H413V257H441V267H451V282H441V271H434V268H421V271H414V282Z'
          : 'M346 261H366V288H346Z M418 261H438V288H418Z',
      ),
      path(ink, 'M370 296H381V306H404V296H415V309H406V317H379V309H370Z'),
    ].join('\n') +
    '</g>'
  )
}
function svg(maskable = false) {
  const scale = maskable ? 0.82 : 1
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 526 526" shape-rendering="crispEdges">\n' +
    '<rect width="526" height="526" fill="' +
    mint +
    '"/>\n' +
    '<g transform="translate(263 263) scale(' +
    scale +
    ') translate(-480 -288)">\n' +
    white +
    '\n' +
    yolk(0, false) +
    '\n' +
    yolk(183, true) +
    '\n</g></svg>\n'
  )
}
fs.writeFileSync('icon.svg', svg())
for (const size of [180, 192, 512, 'maskable']) {
  const maskable = size === 'maskable'
  const width = maskable ? 512 : size
  sharp(Buffer.from(svg(maskable)), { density: (72 * width) / 512 })
    .removeAlpha()
    .png()
    .toFile('icon-' + size + '.png')
}
