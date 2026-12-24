// Česká slova pro rysy obličeje. Podstatné jméno vybere část, přídavné jméno v její tabulce hodnoty.
// Téma: [podstatná jména, [[kmeny, nepravidelný druhý stupeň, parametry, oblast?], …]]. Míru slova řeší grades.js, text čte character/read.js.
export const FACE_TOPICS = {
  head: ['hlav(?:a|y|u|ou|e|ick\\w*)|lebk\\w*|oblicej(?:e|i|em|ik\\w*|ick\\w*)?|tvar(?:i|em|u)?|ksicht\\w*|ciferni\\w*|vizaz\\w*|fyziognomi\\w*|rys(?:y|u|em|ech|ama)?|kebul\\w*|makovic\\w*', [
    // Přirovnání ke zvířeti, věci nebo bytosti platí vždy celé (whole): „trochu koňský obličej“ se neříká.
    ['kulat|okrouhl|kulatouck', '', { headWidth: 0.6, faceLength: -0.6, cheeks: 0.6, chinWidth: 0.3, jawWidth: 0.2 }],
    ['mesickovit|mesicn|kolac', '', { headWidth: 0.6, faceLength: -0.6, cheeks: 0.6, chinWidth: 0.3, jawWidth: 0.2 }, { whole: true }],
    ['protahl|podlouhl|dlouh|protazen|obdelnikov', 'delsi', { faceLength: 0.9, headWidth: -0.35 }],
    ['konsk', '', { faceLength: 0.9, headWidth: -0.35 }, { whole: true }],
    ['kratk', 'kratsi', { faceLength: -0.8 }],
    ['sirok|zplostel|ploch', 'sirsi|plossi', { headWidth: 0.8 }],
    ['uzk|uzouck|stihl|tenk', 'uzsi|tensi|tenci', { headWidth: -0.8 }],
    ['hranat|ctvercov|ctverhrann|krabicovit', '', { jawWidth: 0.9, chinWidth: 0.7, cheeks: -0.1 }],
    ['ovaln|vejcit|elipsovit|soumern|symetrick|pravideln|souladn', '', { faceLength: 0.25, jawWidth: -0.3, chinWidth: -0.2 }],
    ['srdcit|srdcov|srdickov|trojuhelnikov|trojuhelnickov', '', { jawWidth: -0.6, chinWidth: -0.6, cheekbones: 0.5, headWidth: 0.2, cheeks: 0.2 }],
    ['lisc', '', { jawWidth: -0.8, chinWidth: -0.6, cheekbones: 0.5, headWidth: 0.2 }, { whole: true }],
    ['huben|vyhubl|propadl|strhan|vpadl|vyzabl|vychrtl|kostnat|pohubl|prepadl|vychudl', '', { cheeks: -0.9, cheekbones: 0.5, jawWidth: -0.2 }],
    ['baculat|boubelat|buclat|pln|tlust|opuchl|oteklych?|otekl|nafoukl|macat|kypr|mekk', 'tlustsi', { cheeks: 0.9, jawWidth: 0.3, neckWidth: 0.2 }],
    ['ostr|vyrazn|rezan|orezan|vyrysovan|markantn|sochan|chlapsk|muzn|muzsk', '', { cheekbones: 0.8, cheeks: -0.5, jawWidth: 0.4, brow: 0.3 }],
    ['jemn|nezn|zensk|nevyrazn|pekn|krasn|hezk|puvabn|lahodn|pohledn|roztomil|mil|nadhern|prekrasn|atraktivn|libezn|krehk', 'hezci', { brow: -0.8, jawWidth: -0.5, cheekbones: -0.2, noseSize: -0.3, noseWidth: -0.4 }],
    ['andelsk|panenkovsk|elfsk', '', { brow: -0.8, jawWidth: -0.5, cheekbones: -0.2, noseSize: -0.3, noseWidth: -0.4 }, { whole: true }],
    ['detsk|mladick|mlad|mladistv|chlapeck|divc', 'mladsi', { eyeSize: 0.8, faceLength: -0.5, cheeks: 0.6, noseSize: -0.6, noseLength: -0.5, foreheadHeight: 0.4, brow: -0.6, jawWidth: -0.5 }],
    ['drsn|hrub|tvrd|oskliv|brutaln|surov|neotesan|odpudiv|grobiansk|divok|skared|hnusn|ohyzdn|zlovestn|prisern', 'hrubsi', { brow: 0.9, jawWidth: 0.7, chinWidth: 0.5, noseWidth: 0.4, eyeDepth: -0.4 }],
    ['neandrtalsk', '', { brow: 0.9, jawWidth: 0.7, chinWidth: 0.5, noseWidth: 0.4, eyeDepth: -0.4 }, { whole: true }],
    ['velk|obrovsk|mohutn|ohromn|velik', 'vetsi', { head: 0.7 }],
    ['mal|drobn|malick|malink', 'mensi', { head: -0.7 }],
    // Barva obličeje je ruměnec tváří, ne barva celé kůže: „krevnatý obličej“, „rudý obličej“.
    ['krevnat|zarudl|zardel|brunatn|rud|cerven|rumen', 'rudejsi|cervenejsi', { flush: 1 }],
  ]],
  forehead: ['cel(?:o|a|e|em|u)|celick\\w*', [
    ['vysok|velk|vysokansk|obrovsk', 'vyssi|vetsi', { foreheadHeight: 0.8 }],
    ['nizk|mal|nizouck|kratk', 'nizsi|mensi|kratsi', { foreheadHeight: -0.8 }],
    ['vyklenut|klenut|vypoukl|vystoupl|kulat|vystupujic|vydut|zaoblen', '', { foreheadSlope: 0.9 }],
    ['ustupujic|zkosen|sikm|ustoupl|zesikmen|ubihajic', '', { foreheadSlope: -0.9 }],
    ['rovn|ploch', 'plossi', { foreheadSlope: 0.25 }],
    ['sirok', 'sirsi', { headWidth: 0.4, foreheadHeight: 0.2 }],
    ['uzk', 'uzsi', { headWidth: -0.4, foreheadHeight: -0.2 }],
  ]],
  ridge: ['nadocnicov\\w*|nadoc\\w*|oblouk(?:y|u|em|um|ama)?', [
    ['vyrazn|vystoupl|mohutn|siln|velk|hust|masivn|vystupujic|tezk', 'vetsi|tezsi', { brow: 0.9 }],
    ['neandrtalsk', '', { brow: 0.9 }, { whole: true }],
    ['jemn|nevyrazn|mal|slab|ploch|tenk|drobn', 'mensi|plossi|tensi|tenci', { brow: -0.9 }],
  ]],
  eyes: ['oci|ocim|ocich|ocima|oko|oka|okem|ock(?:a|ama|o)|vick\\w*|kukadl\\w*|duhovk\\w*|bulv\\w*|pohled\\w*|zrak\\w*', [
    ['velk|obrovsk|velik|velikansk|ohromn|detsk', 'vetsi', { eyeSize: 0.8 }], // velké, ne vytřeštěné
    ['mal|drobn|malick|malink', 'mensi', { eyeSize: -0.8 }],
    ['prasec|koralkov|mysi', '', { eyeSize: -0.8 }, { whole: true }],
    ['kulat|okrouhl', '', { eyeShape: 0.8, eyeOpen: 0.7, eyeSize: 0.2 }],
    ['sovi', '', { eyeShape: 0.8, eyeOpen: 0.7, eyeSize: 0.2 }, { whole: true }],
    ['vykulen|otevren|vytrestenen|vytresten|vyvalen|vydesen|vyjeven|udiven|prekvapen|rozsiren|poulen', '', { eyeOpen: 1, eyeDepth: 0.4 }],
    ['privren|prizmouren|prihmouren|uzk|ospal|unaven|zuzen|poloprivren|zavren|zasnen|lin|mdl|sterbinov|skviritkov', 'uzsi|linejsi', { eyeOpen: -0.8 }],
    ['mandlov|mandlovit|mandl|orientaln', '', { eyeShape: -0.8, eyeTilt: 0.5, eyeOpen: -0.3, eyeSize: 0.2 }, { whole: true }],
    ['sikm|zesikmen|asijsk', '', { eyeTilt: 0.9, eyeOpen: -0.6 }], // šikmé oči jsou i nízké
    ['kocic|lisc', '', { eyeTilt: 0.9, eyeOpen: -0.45 }, { whole: true }],
    ['smutn|svesen|povisl|povadl|melancholick|uplakan', '', { eyeTilt: -0.9 }],
    ['psi|stenec', '', { eyeTilt: -0.9 }, { whole: true }],
    ['zapadl|hlubok|vpadl|propadl|hloubkov|zapusten', 'hlubsi', { eyeDepth: -0.9 }],
    ['vypoukl|vystoupl|vypoulen|vystupujic|vylezl|poulav', '', { eyeDepth: 0.9, eyeOpen: 0.3 }],
    ['zabi|rybi', '', { eyeDepth: 0.9, eyeOpen: 0.3 }, { whole: true }],
    ['vzdalen|sirok|oddalen', 'sirsi', { eyeSpacing: 0.9 }],
    ['blizk|tesn|sblizen', 'blizsi', { eyeSpacing: -0.9 }],
    ['jasn|bystr|pichlav|zariv|ziv|pronikav|jiskriv|uprimn', '', { eyeOpen: 0.45, eyeSize: 0.1 }],
    ['prisn|zl|vrazedn|zlostn', '', { eyeOpen: -0.4, brow: 0.9 }],
    ['vesel|usmevav|smejic|laskav|mil|dobrosrdecn', '', { eyeOpen: -0.4, mouthCorners: 0.45 }],
  ]],
  nose: ['nos(?:u|em|e|y|ik\\w*|an\\w*|isk\\w*)?|frac(?:ek|ku|kem)|frnak\\w*|rypak\\w*|cumak\\w*|nozdr\\w*|chripi|rafak\\w*', [
    // Nos: slovo určuje jen to, co ho definuje (pevné hodnoty), typickou podobu (like) doplní tam,
    // kde o části text nic jiného neříká, a oblast (is) říká, kdy na nos slovo ještě sedí.
    // Dolní mez oblasti je nejvýš třetina pevné hodnoty, aby do ní patřil i „nepatrně“ odstupňovaný tvar.
    ['velk|obrovsk|velik|velikansk|mohutn|ohromn|poradn', 'vetsi', { noseSize: 0.8 },
      { like: { noseLength: 0.6, noseWidth: 0.4 }, is: { noseSize: [0.25, 1] } }],
    ['mal|drobn|malick|malink|jemn|knofl|knoflik|knoflikov|detsk|nezn', 'mensi', { noseSize: -0.6 },
      { like: { noseLength: -0.5, noseWidth: -0.4 }, is: { noseSize: [-1, -0.2], noseLength: [-1, 0.1], noseWidth: [-1, 0.2] } }],
    ['dlouh|protahl|dlouhansk', 'delsi', { noseLength: 0.9 }, { like: { noseSize: 0.2 }, is: { noseLength: [0.3, 1] } }],
    ['kratk|kratouck', 'kratsi', { noseLength: -0.9 }, { is: { noseLength: [-1, -0.3] } }],
    ['sirok|tlust|masit|rozplacl|rozplesl|hrub|rozsiren', 'sirsi|tlustsi|hrubsi', { noseWidth: 0.9 }, { is: { noseWidth: [0.3, 1] } }],
    ['uzk|tenk|stihl|uzouck|aristokratick', 'uzsi|tensi|tenci', { noseWidth: -0.9 }, { is: { noseWidth: [-1, -0.3] } }],
    // Orlí nos má hrb a špičku rovně nebo dolů; se zdviženou špičkou už je jen hrbatý.
    ['orl|orlic|zahnut|rimsk|ohnut|klenut', '',
      { noseHump: 0.9 }, { like: { noseTip: -0.25, noseSize: 0.15 }, is: { noseHump: [0.3, 1], noseTip: [-1, 0.15] } }],
    ['jestrab|skobovit|skob|hakovit|zoban|zobanovit|sup|supi|papousc|papouskovit|carodejnick', '',
      { noseHump: 0.9 }, { like: { noseTip: -0.25, noseSize: 0.15 }, is: { noseHump: [0.6, 1], noseTip: [-1, 0.15] }, whole: true }],
    ['hrbat|hrbolat|kriv', '', { noseHump: 0.9 }, { is: { noseHump: [0.3, 1] } }],
    ['rovn|reck|prim|rovnouck|klasick', '', { noseHump: 0.15, noseTip: 0 }, { is: { noseHump: [-0.2, 0.2], noseTip: [-0.3, 0.3] }, whole: true }], // rovnost se nestupňuje
    ['prohnut|sedlovit|sedlov', '', { noseHump: -0.9 }, { is: { noseHump: [-1, -0.3] } }],
    // Zdvižený nos nemá hrb: hřbet je rovný nebo prohnutý.
    ['zdvizen|zvednut|nahoru|ohrnut|prsat|prsav|pozvednut|vzhuru|skokansk|drz', '', { noseTip: 0.9 },
      { like: { noseHump: -0.4, noseLength: -0.25 }, is: { noseTip: [0.3, 1], noseHump: [-1, 0.3] } }],
    ['svesen|dolu|povisl|visic|sklopen|sklonen', '', { noseTip: -0.9 }, { is: { noseTip: [-1, -0.3] } }],
    ['bambulat|bambulovit|bambul|kulat', '', { noseBulb: 1 },
      { like: { noseWidth: 0.25 }, is: { noseBulb: [0.33, 1], noseWidth: [-0.3, 1] } }],
    ['cibulovit|cibulov|cibul|bramborovit|bramborov|brambor|bramborak|kartof|klaunsk', '', { noseBulb: 1 },
      { like: { noseWidth: 0.25 }, is: { noseBulb: [0.66, 1], noseWidth: [-0.3, 1] }, whole: true }],
    // Špičatý nos nemůže být zároveň široký.
    ['spicat|ostr|zaspicatel|pichlav', '', { noseBulb: -1 },
      { like: { noseWidth: -0.25, noseSize: 0.15 }, is: { noseBulb: [-1, -0.33], noseWidth: [-1, 0.3] } }],
    ['ploch|placat|zplostel|zplacl|nevyrazn', 'plossi', { noseSize: -0.9 },
      { like: { noseWidth: 0.25 }, is: { noseSize: [-1, -0.3] } }],
    ['boxersk|rozbit|prerazen|zlomen', '', { noseSize: -0.9 }, { like: { noseWidth: 0.25 }, is: { noseSize: [-1, -0.6] }, whole: true }],
    ['vyrazn|vystoupl|vystupujic|vycnivajic|markantn', '', { noseSize: 0.9 }, { is: { noseSize: [0.3, 1] } }],
  ]],
  corners: ['koutk(?:y|u|em|ama|ech|um)|koutek', [
    ['nahoru|zdvizen|zvednut|usmevav|vesel|pozvednut|vzhuru|vytocen', 'vys|vyse', { mouthCorners: 0.9 }],
    ['dolu|svesen|povisl|smutn|spusten|pokles|poklesl|stazen', 'niz|nize', { mouthCorners: -0.9 }],
  ]],
  lips: ['rty|rtu|rtum|rtech|ret|rt(?:em|ama|iky|icky)|ret[ie]k|pysk\\w*', [
    ['pln|tlust|masit|siln|velk|smysln|naspulen|kypr|vyrazn|napumpovan|bohat|botoxov|oteklych?|otekl|stavnat|polibiteln', 'tlustsi|vetsi', { lips: 0.9 }],
    ['uzk|tenk|mal|uzouck|tenouck|drobn|nevyrazn|sevren|stisknut|jemn', 'uzsi|tensi|tenci|mensi', { lips: -0.9 }],
    ['sirok', 'sirsi', { mouthWidth: 0.8 }],
    ['zapadl|vpadl|propadl', '', { mouthDepth: -0.9 }],
    ['usmevav|usmat|vesel', '', { mouthCorners: 0.9, mouthWidth: 0.2 }],
    ['smutn|svesen|mrzut|zamracen|prisn', '', { mouthCorners: -0.9 }],
  ]],
  // „horní ret“ a „spodní ret“: čtení je předem spojí do jednoho slova (phrases.js).
  upperLip: ['horniret', [
    ['pln|tlust|masit|siln|velk|odul|naspulen|kypr|vyrazn|vystoupl', 'plnejsi|tlustsi|vetsi', { upperLip: 0.9 }],
    ['uzk|tenk|mal|drobn|nevyrazn', 'uzsi|tensi|tenci|mensi', { upperLip: -0.9 }],
  ]],
  lowerLip: ['spodniret', [
    ['pln|tlust|masit|siln|velk|odul|naspulen|kypr|vyrazn|previsl|povisl|ohrnut|vystoupl', 'plnejsi|tlustsi|vetsi', { lowerLip: 0.9 }],
    ['uzk|tenk|mal|drobn|nevyrazn', 'uzsi|tensi|tenci|mensi', { lowerLip: -0.9 }],
  ]],
  mouth: ['usta|ustech|usty|ustum|ust|pus(?:a|u|e|ou|y|inka|inku|inkou)|hub(?:a|u|e|ou|y|icka)|tlam\\w*|papul\\w*', [
    ['velk|sirok|obrovsk|prostoreck', 'vetsi|sirsi', { mouthWidth: 0.9 }],
    ['zabi', '', { mouthWidth: 0.9 }, { whole: true }],
    // Malá ústa mívají i užší rty; plné rty, pokud je popis zmíní, platí dál.
    ['mal|uzk|drobn|malink|malick', 'mensi|uzsi', { mouthWidth: -0.9 }, { like: { lips: -0.4 }, is: { mouthWidth: [-1, -0.3] } }],
    ['pln|smysln|naspulen|kypr|masit', '', { lips: 0.9 }],
    ['tenk|sevren', 'tensi|tenci', { lips: -0.9 }],
    // Zapadlá ústa bezzubého starce, vystouplá ústa s předsunutými rty.
    ['zapadl|vpadl|propadl|bezzub|stareck', '', { mouthDepth: -0.9 }],
    ['vystoupl|vystrcen|vysunut|predsunut|vystupujic', '', { mouthDepth: 0.9 }],
    ['usmevav|usmat|vesel|rozesmat', '', { mouthCorners: 0.9, mouthWidth: 0.2 }],
    ['smutn|svesen|mrzut|zamracen|prisn|povisl', '', { mouthCorners: -0.9 }],
  ]],
  cheekbones: ['licn\\w*|jarmov\\w*|lic(?:e|i|ich|emi|nim)|kost(?:i|mi|ma|em|ech)', [
    ['vyrazn|vysok|vystoupl|ostr|siln|velk|sirok|vystupujic|markantn|posazen|slovansk|rezan', 'vyssi|vetsi|sirsi', { cheekbones: 0.9 }],
    ['nevyrazn|ploch|jemn|mal|nizk|uzk|slab', 'plossi|mensi|nizsi|uzsi', { cheekbones: -0.9 }],
    ['propadl|vpadl|huben|strhan', '', { cheeks: -0.9 }],
    ['pln|baculat|buclat|kulat|boubelat', '', { cheeks: 0.9 }],
  ]],
  cheeks: ['tvare|tvari|tvarich|tvaremi|tvarick\\w*', [
    ['pln|baculat|buclat|boubelat|kulat|velk|tlust|krecc|krec|nafoukl|macat|oteklych?|otekl', 'vetsi|tlustsi', { cheeks: 0.9 }],
    ['propadl|vpadl|huben|mal|uzk|vyhubl|strhan|pohubl|kostnat|prepadl', 'mensi|uzsi', { cheeks: -0.9 }],
    // Barva tváří je ruměnec, kůže kolem zůstane.
    ['rud|cerven|zarudl|zardel|brunatn|krevnat|rumen|nacervenal|planouc|horic', 'rudejsi|cervenejsi', { flush: 1 }],
    ['ruzov|narudl|ruzol|ruzovouck', 'ruzovejsi', { flush: 0.55 }],
  ]],
  jaw: ['celist\\w*|sanic\\w*|sanc\\w*', [
    ['sirok|siln|mohutn|hranat|vyrazn|velk|ostr|masivn|pevn|muzn|tvrd', 'sirsi|vetsi', { jawWidth: 0.9 }],
    ['uzk|jemn|mal|slab|stihl|nevyrazn|drobn', 'uzsi|mensi', { jawWidth: -0.9 }],
  ]],
  chin: ['brad(?:a|y|e|u|ou)|podbrad\\w*', [
    ['velk|vyrazn|siln|mohutn|energick|masivn|markantn', 'vetsi', { chinLength: 0.7, chinForward: 0.7, chinWidth: 0.4 }],
    ['mal|slab|drobn|nevyrazn|jemn|malick', 'mensi', { chinLength: -0.7, chinForward: -0.5, chinWidth: -0.2 }],
    ['dlouh|protahl', 'delsi', { chinLength: 0.9 }],
    ['kratk', 'kratsi', { chinLength: -0.9 }],
    ['spicat|uzk|ostr|zaspicatel', 'uzsi', { chinWidth: -1, chinLength: 0.25 }],
    ['sirok|hranat', 'sirsi', { chinWidth: 0.9 }],
    ['kulat|obl|zaoblen|okrouhl', '', { chinWidth: 0.3, chinForward: -0.1 }],
    ['vystoupl|vystrcen|predsunut|vysunut|vystupujic|predkus', '', { chinForward: 1 }, { like: { chinLength: 0.3 }, is: { chinForward: [0.3, 1] } }],
    ['ustupujic|zapadl|ustoupl|zasunut|uskocen', '', { chinForward: -1 }],
  ]],
  ears: ['us(?:i|ima|im|ich)|uch(?:o|a|em|u)|boltc\\w*|boltec|usisk\\w*|ousk\\w*|slech\\w*', [
    ['velk|obrovsk|velik|ohromn|dlouh', 'vetsi|delsi', { earSize: 0.9 }],
    ['sloni|slon', '', { earSize: 0.9 }, { whole: true }],
    ['mal|drobn|malick|malink', 'mensi', { earSize: -0.9 }],
    ['odstavajic|odstal|odstat|roztazen', '', { earOut: 0.9 }],
    ['plachtovit|placht|netopyr', '', { earOut: 0.9 }, { whole: true }],
    ['prilehl|pritiskl|pritisknut|prilehav|prilepen', '', { earOut: -0.9 }],
    ['spicat|zaspicatel|ostr', '', { earPoint: 1 }],
    ['elf|elfsk|elfov|skritkovsk|kocic|lisc', '', { earPoint: 1 }, { whole: true }],
    ['kulat|lidsk', '', { earPoint: 0 }],
  ]],
  neck: ['krk(?:u|em|y)?|krc(?:ek|ku|kem)|sij\\w*|hrdl\\w*|zatyl\\w*', [
    ['dlouh|vysok', 'delsi', { neckLength: 0.9 }],
    // Labutí šíje je vždy dlouhá a štíhlá.
    ['labut|zirafi', '', { neckLength: 0.9 }, { like: { neckWidth: -0.5 }, is: { neckLength: [0.6, 1], neckWidth: [-1, 0] }, whole: true }],
    ['kratk|zadn', 'kratsi', { neckLength: -0.9 }],
    ['siln|tlust|sirok|mohutn|velk|svalnat|pevn', 'tlustsi|sirsi|vetsi', { neckWidth: 0.9 }],
    // Býčí šíje je vždy mohutná a krátká: nemá slabší ani silnější stupeň (whole).
    ['byc|byk', '', { neckWidth: 1 }, { like: { neckLength: -0.5 }, is: { neckWidth: [0.75, 1], neckLength: [-1, -0.2] }, whole: true }],
    ['tenk|uzk|huben|stihl|slab|mal|utl|krehk|stihlouck', 'tensi|tenci|uzsi|mensi', { neckWidth: -0.9 }],
  ]],
  // „přísný výraz“, „smutný úsměv“: co se dá z nálady vidět na obličeji.
  look: ['vyraz(?:u|em|y)?|mimik\\w*|grimas\\w*|usmev(?:u|em|y)?|usmes\\w*', [
    ['vesel|usmevav|usmat|prijemn|pratelsk|mil|laskav|radostn|stastn|dobrack|sirok', '', { mouthCorners: 0.9, mouthWidth: 0.2 }],
    ['smutn|zkrousen|nestastn|ustaran|melancholick|zklaman', '', { mouthCorners: -0.9, eyeTilt: -0.45 }],
    ['prisn|zamracen|mrzut|zl|nastvan|vazn|nepratelsk|hroziv|zlovestn|nevrl|drsn|chladn|tvrd', '', { mouthCorners: -0.9, brow: 0.9, eyeOpen: -0.4 }],
    ['unaven|ospal|znuden|zasnen|lhostejn', '', { eyeOpen: -0.8 }],
    ['prekvapen|vydesen|udiven|vyjeven|vystrasen', '', { eyeOpen: 1 }],
    ['nevinn|detsk|naivn', '', { eyeSize: 0.8, eyeOpen: 0.25 }],
  ]],
};
