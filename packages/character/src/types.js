// Typy, na které odkazuje JSDoc v celém projektu. Za běhu se nic z toho nepoužívá, kontroluje je `npm run typecheck`.
// Ostatní balíčky je berou z rozhraní tohoto balíčku (index.js).

/**
 * @typedef {'male' | 'female'} Sex
 */

/**
 * Tvar těla a obličeje: klíč z PARAMS, FACE, COLOR_PARAMS, SCAR_PARAMS nebo HAIR_PARAMS → hodnota od −1 do 1
 * (meze viz SHAPE_RANGES). Chybějící klíč znamená původní model, u klíčů z AUTOMATIC hodnotu podle věku a pohlaví.
 * @typedef {Record<string, number>} Shape
 */

/**
 * Účes. Čísla jsou od 0 do 1.
 * @typedef {object} HairStyle
 * @property {number} length délka (v metrech viz hairLength)
 * @property {number} sides délka po stranách a vzadu vůči vršku
 * @property {number} nape vlasy na zátylku, 0 = jako ostatní
 * @property {number} volume objem
 * @property {number} curl 0 rovné, 1 drobné kudrny
 * @property {number} messy rozcuchání
 * @property {number} fringe ofina
 * @property {string} comb směr česání: side, forward, back, up
 * @property {string} part pěšinka: none, left, right, center
 * @property {string} tie stažení: none, ponytail, low, twintails, bun, braid, sidebraid (cop přes rameno), braids,
 *   half (horní část stažená), topknot (drdol na temeni), crownbraid (cop kolem hlavy), cornrows (copánky u hlavy),
 *   viking (vršek do copu)
 * @property {string} crown temeno: full, receding, balding, tonsure, mohawk
 * @property {boolean} dreads dredy
 * @property {number} behind vlasy zastrčené za ušima
 * @property {number} wisps volné pramínky u spánků
 */

/**
 * Vousy. Délky jsou od 0 (oholeno) do 1, do 0.1 je to strniště.
 * @typedef {object} BeardStyle
 * @property {number} mustache knír
 * @property {number} chin brada
 * @property {number} jaw tváře a čelist
 * @property {number} burns kotlety
 * @property {number} soul pod rtem
 * @property {number} curl kudrnatost 0–1
 * @property {number} density hustota 0–1
 * @property {string} tip tvar kníru: none, curled (nakroucený), drooping (mroží), horseshoe (podkova kolem úst),
 *   thin (tenký knírek)
 * @property {boolean} braid spletená brada
 * @property {boolean} join knír spojený s bradkou
 * @property {boolean} strap jen pás po čelisti
 */

/**
 * Obočí, všechno od 0 do 1.
 * @typedef {object} BrowStyle
 * @property {number} length délka
 * @property {number} thick výška
 * @property {number} density hustota
 * @property {number} arch klenutí
 * @property {number} angle 0 oblé, 1 zalomené
 * @property {number} join srostlé nad nosem
 */

/**
 * Vlasy, vousy a obočí se společnou barvou #rrggbb.
 * @typedef {{ hair: HairStyle, beard: BeardStyle, brow: BrowStyle, color: string }} Groom
 */

/**
 * Barvy těla #rrggbb.
 * @typedef {object} Colors
 * @property {string} skin
 * @property {string} eyes
 * @property {?string} lips null = přirozené rty podle pleti
 * @property {?string} shadow oční stíny, null = bez nich
 * @property {number} shadowStrength síla očních stínů v procentech
 */

/**
 * Kresba obličeje pro styl 2D: díl z DRAWING → předloha (p01–p92). Chybějící díl = bez kresby.
 * @typedef {Record<string, string>} Drawing
 */

/**
 * Chování: vlastnost z BEHAVIOR → jedna z jejích hodnot.
 * @typedef {Record<string, string>} Behavior
 */

/**
 * Postava. Samotná má jen shape, groom a colors, další klíče přidávají doplňky (viz Extra).
 * @typedef {object} Character
 * @property {Shape} shape
 * @property {Groom} groom
 * @property {Colors} colors
 * @property {Drawing} [drawing] s doplňkem drawingPart
 * @property {Behavior} [behavior] s doplňkem behaviorPart
 * @property {any[]} [outfit] s doplňkem outfitPart z balíčku clothes, kus popisuje jeho typ Piece
 */

/**
 * Jedna úprava postavy přečtená z textu. Použije ji applyOps, v pořadí podle rank.
 * @typedef {object} Op
 * @property {number} rank pořadí: 0 celkový dojem, 1 stavba těla, 2 části, 3 přesná čísla
 * @property {Shape} [set] hodnoty tvaru, které platí vždy
 * @property {Shape} [like] typické hodnoty, platí jen u parametrů, které jsou zatím výchozí
 * @property {Record<string, [number, number]>} [is] oblast, ve které slovo platí: klíč → [od, do]
 * @property {string[]} [unset] klíče, které se vrátí do výchozího stavu
 * @property {boolean} [add] hodnoty set se přičtou ke stavbě těla
 * @property {boolean} [whole] slovo nemá stupně
 * @property {(groom: Groom) => Groom} [groom] úprava vlasů, vousů nebo obočí
 * @property {(groom: Groom) => Groom} [alone] úprava, která nahradí předchozí vousy
 * @property {{ part: string, color: ?(string | number) }} [paint] obarvení části, null = výchozí barva
 * @property {string} [said] slovo, ze kterého úprava vznikla
 */

/**
 * Výsledek čtení slovního popisu.
 * @typedef {object} Description
 * @property {Sex} sex
 * @property {Character} character
 * @property {Op[]} ops úpravy, ze kterých postava vznikla
 * @property {string[]} unknown neznámá slova
 * @property {string[]} unseen co postava zatím neumí
 * @property {string[]} ignored co zatím nic nezmění, ale načtení souboru nebrání
 * @property {[string, string][]} guessed opravené překlepy: [původní, opravené]
 * @property {string[]} clash slova, která si odporují, takže na výslednou postavu nesedí („orlí zdvižený nos“)
 * @property {string[]} dropped věty o tom, co postava tohoto pohlaví mít nemůže, a proto se nepoužilo
 * @property {string[]} remarks věty o slovech, která nic nemění
 */

/**
 * Ohlásí neplatné místo v JSON (třeba 'behavior.mood') tím, že vyhodí chybu.
 * @typedef {(where?: string) => void} Invalid
 */

/**
 * Doplněk postavy pro personWith, třeba oblečení nebo chování.
 * @typedef {object} Extra
 * @property {string} key klíč na postavě i v JSON
 * @property {(sex?: Sex) => any} empty výchozí hodnota
 * @property {(text: string) => ExtraText} read vybere z textu svoje věty
 * @property {(value: any, sex?: Sex) => string} words věty do popisu, nebo ''
 * @property {(value: any, sex: Sex, invalid: Invalid) => any} load ověří hodnotu z JSON (undefined u staršího souboru)
 */

/**
 * Co si doplněk vzal z textu.
 * @typedef {object} ExtraText
 * @property {string} text zbytek textu
 * @property {(sex: Sex) => any} value přečtená hodnota
 * @property {string[]} [unseen] nepodporované výrazy
 * @property {string[]} [ignored] výrazy, které zatím nic nezmění, ale načtení souboru nebrání
 * @property {{ male: number, female: number }} [endings] kolik přídavných jmen má který rod
 */

/**
 * Posuvník: [klíč, popisek, nápověda, minimum (−1), maximum (1)].
 * @typedef {[key: string, label: string, hint: string, min?: number, max?: number]} ParamRow
 */

/**
 * Řádek nabídky s výběrem. Ostatní klíče říkají, kterou část postavy řádek mění.
 * @typedef {object} MenuRow
 * @property {string} label
 * @property {string} [none] popisek výchozí volby
 * @property {{ label: string, tag: string, effect?: Shape }[]} options tag je výraz z popisu
 * @property {boolean} [age] věk
 * @property {boolean} [body] stavba těla
 * @property {string[]} [only] jen tyto parametry tvaru
 * @property {string} [color] barva části
 * @property {string} [beard] vlastnost vousů
 */

/**
 * Póza kostry: 'kost.pohyb' (třeba 'upperarm_l.flex') → úhel ve stupních. Co chybí, zůstává v klidu.
 * @typedef {Map<string, number>} Pose
 */

/**
 * Úkol pro Brain.
 * @typedef {object} Task
 * @property {string} type stop, home, walk, sidestep, turn, roll nebo gesture
 * @property {string} [name] jméno gesta
 * @property {number} [count] kolikrát nebo kolik kroků
 * @property {number} [side] 1 vlevo, −1 vpravo, 0 neurčeno
 * @property {number} [dir] chůze: 1 dopředu, −1 dozadu
 * @property {number} [angle] otočení ve stupních, kladné doleva
 * @property {boolean} [run] běh místo chůze
 * @property {boolean} [back] kotoul vzad
 */

/**
 * Nejvyšší počet trojúhelníků.
 * @typedef {object} BodyTarget
 * @property {number} body tělo
 * @property {number} face hlava i s očima
 */

/**
 * Pokrývka hlavy, jak ji potřebuje účes. hidden: všechny vlasy schová, press: stlačí bod vlasů pod pokrývku.
 * @typedef {{ hidden: boolean, press: (point: import('three').Vector3) => void }} HairCover
 */

/**
 * Doplněk modelu, který leží na postavě (třeba šatník).
 * @typedef {object} Attachment
 * @property {Map<string, import('three').SkinnedMesh>} parts sítě
 * @property {() => void} unmask vrátí kůži původní síť, než se jí vymění indexy
 * @property {(dt: number, loose?: boolean) => void} animate
 * @property {import('./body/loose.js').Loose} [loose] části, které se nemusí počítat v každém snímku
 */

export {};
