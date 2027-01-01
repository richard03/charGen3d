// Volná čeština → slova, kterým rozumí slovníky postavy, obličeje, vlasů a barev. Text je tu bez diakritiky a malými písmeny.
// Nové spojení nebo typ postavy = nový řádek. Pravidla se zkouší shora dolů.
// Rychlá zkouška, jestli se některé pravidlo textu vůbec týká.
export const anyOf = (rules) => {
  const re = new RegExp(rules.map((r) => r.source).join('|'));
  return (text) => re.test(text);
};
const w = (s) => new RegExp(`(?<![a-z])(?:${s})(?![a-z])`, 'g');

// Spojení, která stačí přepsat jiným slovem.
/** @type {[RegExp, string][]} */
export const REWRITES = [
  ['(?:velmi|hodne|vyrazne|extremne|uplne) tmav(\\w*)(?= (?:kuz|plet|pokozk|teint))', 'tmave hned$1'], // velmi tmavá kůže je tmavě hnědá
  ['(?:daleko|siroko) od sebe(?: posazen\\w*)?|(?:siroce|daleko) (?:posazen|rozmisten|rozestoupen)\\w*', 'vzdalene'], ['dal(?:e)? od sebe', 'vzdalenejsi'],
  ['bliz(?:e|s)? (?:k |u )?sebe', 'blizsi'], ['(?:blizko|tesne|uzko) (?:u |k |vedle )?sebe(?: posazen\\w*)?|u sebe|blizko posazen\\w*', 'blizke'],
  ['hluboko (?:posazen|zasazen|vsazen|zapadl|usazen)\\w*|hluboko|s hloubkou', 'zapadle'], ['ostre (?:rezan|vyrysovan|tesan)\\w*', 'ostre'], ['vysoko (?:posazen|polozen)\\w*(?= licn| kost)', 'vysoke'], ['nizko (?:posazen|polozen)\\w*(?= licn| kost)', 'nizke'],
  ['do mandle|ve tvaru mandl\\w*|tvaru mandl\\w*', 'mandlove'], ['smerem(?= nahoru| dolu| vzhuru)', ''], ['do kopce', 'nahoru'],
  ['(?:az )?(?:(?:do|k|ke|po|pod|na) )(?:pas|pasu|kolen(?:a|um)?|zadek|zadku|zem|zeme|paty|pat|kotnik\\w*|kriz\\w*)(?= |$|[,.])(?! sahaj)', ' nejdelsi '],
  ['(?:az )?(?:(?:do|k|ke|po|pod|pulky?) )(?:pulk\\w* )?(?:zada?|zadum|lopat\\w*|prsa|prsou|prsum|hrudi?)', ' dlouhe '],
  ['(?:az )?(?:(?:do|k|ke|po|na|nad|pod) )(?:ramena|ramenum|ramen)', ' polodlouhe '], ['stredne dlouh\\w*', 'polodlouhe'], ['(?:az )?(?:po|k|nad) (?:usi|usim)', ' kratke '],
  ['(?:na)?kratko (?:ostrihan|strizen|zastrizen|sestrihan|ostrizen)\\w*|kratce (?:ostrihan|strizen|zastrizen|sestrihan|ostrizen)\\w*', 'kratke'],
  // Střední výška je výchozí, nic nemění; „průměrná postava“ by vynulovala i tloušťku („tlustý muž středního vzrůstu“).
  ['(?:stredn|prumern|normaln|bezn)\\w* (?:vysk|vzrust|velikost)\\w*|stredne (?:vysok|velk|urostl)\\w*', ''],
  ['stredne siln\\w*|stredni postav\\w*', 'prumerna postava'],
  ['(?:vetsi|vyssi)(?:ho)? vzrustu', 'vyssi postava'], ['(?:mensi|nizsi)(?:ho)? vzrustu', 'nizsi postava'],
  ['pri tele|silnejsi postav\\w*|moletk\\w*|plnejsich tvaru', 'baculata postava'], ['v kondici|ve forme', 'atleticky'], ['bez svalu', 'slabe svaly'],
  ['hust(?:e|ym|y) zarostl\\w*', 'plnovous'], ['se strapatou hlavou', 'se strapatymi vlasy'],
  ['2(?= cop| culi| ohon| pleten)', 'dva'], ['(?:vztekl|bojovn)\\w* pohled\\w*', 'prisny pohled'],
  // Starší a knižní obraty: „suchá postava“ je hubená, „nadprůměrná výška“ vysoká.
  ['such(?:a|y|e|ou|eho|ym|ych)(?= postav| tel| oblicej| tvar| lic)', 'hubena'], ['sussi(?:ho|m)?(?= postav| tel| oblicej| tvar)', 'hubenejsi'],
  ['nadprumern\\w* (?:vysk\\w*|vzrust\\w*)|nadprumerne vysok\\w*', 'vysoka postava'], ['podprumern\\w* (?:vysk\\w*|vzrust\\w*)|podprumerne vysok\\w*', 'mala postava'],
  ['nezdrav\\w*(?= plet| kuz| barv| pokozk)', 'pobledla'],
  // Složené barvy: „světlohnědé vousy“, „tmavomodré oči“; „vodově modré“ je světlá modrá, „snivě“ barvu nemění.
  ['svetlo(hned|modr|zelen|sed|sediv|ruzov|cerven|fialov|zlut|oranz|kastan|blond|rezav|zrzav|zlat|cern)(\\w*)', 'svetle $1$2'],
  ['tmavo(hned|modr|zelen|sed|sediv|ruzov|cerven|fialov|zlut|oranz|kastan|blond|rezav|zrzav|zlat|cern)(\\w*)', 'tmave $1$2'],
  ['vodove(?= modr)', 'svetle'], ['snive(?= modr| hned| zelen| sed| cern| svetle| tmave)', ''],
  // Vousy a jejich absence.
  ['(?:lehk\\w* |jemn\\w* |slab\\w* )?chmyri\\w*(?: (?:nad|pod) (?:usty|rtem|horn\\w* rtem|nosem))?|(?<!tenk\\w* )(?<!tenounk\\w* )(?:knirek|knirk\\w*)', 'kratky ridky knir'],
  ['hol(?:a|e|ou|ych|ym) (?:tvar\\w*|lic\\w*|brad\\w*)|(?:hladce )?oholen\\w* (?:tvar\\w*|oblicej\\w*|brad\\w*|lic\\w*)|bezvous\\w*', 'bez vousu'],
  ['cup(?:ek|ky|cich)|copanek', 'cop'], ['cupk(?:u|em)', 'copu'],
  // Rty zvlášť: čtení zná jen jednoslovná podstatná jména.
  ['horni (?:ret|rtu|rtem|retik\\w*|pysk\\w*)', 'horniret'], ['(?:spodni|dolni) (?:ret|rtu|rtem|retik\\w*|pysk\\w*)', 'spodniret'],
  ['(?:svesen|spadl|poklesl|povisl)\\w* (?:(?:spodni|dolni) )?celist\\w*', 'dlouha ustupujici brada'],
].map(([re, to]) => [w(re), to]);

// Přirovnání a slova, která v sobě mají část těla i vlastnost. Význam je zase popis.
// Slovo před nimi („trochu nosatý“) mění míru celého významu.
export const MEANINGS = [
  ['bez (?:liceni|make ?up\\w*|make-up\\w*|makeup\\w*)|nenalicen\\w*|nenamalovan\\w*', 'žádné oční stíny, přirozené rty'],
  // ustálená spojení
  ['kost a kuze|jen kosti|jako (?:kostlivec|kostra|smrtka|lunt|nitka|tycka|tyc|sirka|trtina|chrt|vyzle|parat\\w*|raj\\w*)', 'vychrtlá postava'],
  ['(?:jako )?hrom(?:em)? do polic\\w*|jako (?:hora|skala|medved|byk|bejk|buvol|vul|tur|kun)|hora svalu|same svaly|(?:samy|plny|plna) sval\\w*|svalovec|svalovk\\w*', 'statná postava'],
  ['jako (?:sud|becka|becku|prase|buran|vepr|slon|hroch|koule|balon|buchta|bochanek)', 'tlustá postava, velké břicho'], ['jako (?:topol|jedle|vez|zirafa|dlouhan|bidlo|hul|smrk)', 'vytáhlá postava'],
  ['jako (?:proutek|lan|lane|gazela|laska|modelk\\w*|vila|panenka)', 'štíhlá postava, dlouhé nohy'], ['(?:jako )?presypaci(?:ch)? hodin\\w*', 'široké boky, ploché břicho, mohutný hrudník'],
  ['tvaru hrusky|jako hruska|hruskovit\\w*', 'široké boky, úzká ramena'], ['tvaru (?:v|pismene v|trojuhelniku)|do v', 'široká ramena, ploché břicho'], ['tvaru jablka|jablkovit\\w*', 'velké břicho'],
  ['(?:poradny )?kus chlap\\w*', 'statná postava'], ['o (?:pul )?hlavu vyssi(?: nez \\w+)?', 'vysoká postava'], ['o (?:pul )?hlavu mensi(?: nez \\w+)?', 'malá postava'],
  ['(?:s |ma )?(?:velk|tezk|vyrazn|znacn|obrovsk|siln)\\w* nadvah\\w*', 'obézní postava'], ['(?:s |ma )?(?:lehk|mirn|mal|drobn|nepatrn)\\w* nadvah\\w*', 'baculatá postava'],
  ['(?:s |ma )?nadvah\\w*', 'tlustá postava'], ['krev a mleko', 'baculatá postava, růžová kůže, plné tváře'], ['(?:jako )?(?:z )?plakatu', 'atletická postava'],
  // kdo to je: výška a váha
  ['obr|obr(?:a|em|ovi|yne|yni)|gigant\\w*|kolos\\w*|titan\\w*|golias\\w*', 'obrovská postava'], ['cahoun\\w*|dlouhan\\w*|vytahlik\\w*|bidlo|slahoun\\w*', 'vytáhlá postava'],
  ['hromotluk\\w*|haban\\w*|korba|gorila|gorily|bijec\\w*|ranar\\w*|vazoun\\w*|valibuk\\w*', 'statná postava, široká ramena'],
  ['kulturist\\w*|bodybuilder\\w*|silak\\w*|herkul\\w*|silac\\w*', 'extrémně svalnatá postava'], ['atlet(?:a|em|y|u|ka|ku|kou|ky)?|sportov(?:ec|ce|cem|kyne|kyni)|gymnast\\w*|bezec|bezce|bezkyne|tanecni\\w*|baletk\\w*', 'atletická postava'],
  ['tlust(?:och|ocha|oska|oska\\w*|as\\w*)|tlouste?k\\w*|tloustik\\w*|buclik\\w*|boubel(?:ka|ku|ky|kou)|otesanek\\w*|spekoun\\w*|cvalik\\w*|bumbrlic\\w*|valibruch\\w*|bachrac\\w*', 'tlustá postava, plné tváře'],
  ['hubenour\\w*|vyzl(?:e|etem|ata)|kostliv(?:ec|ce|cem)|kostroun\\w*|tintitko|strasidlo|zombi\\w*', 'vychrtlá postava, propadlé tváře'],
  ['strizlik\\w*|drob(?:ek|ecek)|drobk\\w*|prcek|prck\\w*|prte?\\b|mrnous\\w*|malicek|skrcek|skrck\\w*|zakrsl(?:ik\\w*|ec)|pidimuzik\\w*|palecek', 'malá drobná postava'],
  // kdo to je: věk a pohlaví
  ['miminko|batole|nemluvne|kojenec', 'nejmenší postava, velká hlava, dětský obličej, krátké nohy, baculatá postava'],
  ['dite|ditete|ditko|decko|chlapec(?:ek)?|chlapc\\w*|kluk(?!u)\\w*|klucin\\w*|hol(?:cick\\w*|ci(?:na|ny|ne|nu))|devcatk\\w*|skolak\\w*|skolack\\w*|haranta?|capart\\w*', 'velmi malá postava, dětský obličej'],
  ['star(?:ec|ce|cem|ik\\w*|en(?:a|ka|ky|ku|kou)|ousek)|ded(?:a|ek|ka|kem|ecek|ula)|babk?(?:a|y|u|ou)|babi(?:cka|cku|cky|ckou|zna|znu)?|kmet\\w*|duchodc\\w*|duchodkyn\\w*|senior\\w*|prestarl\\w*|vetch\\w*', '75 let'],
  ['stredn\\w* vek\\w*|stredn\\w* let', '45 let'], ['star(?:si|siho|sim|ejsi)|postarsi\\w*', '60 let'],
  ['(?:nej)?star(?:y|a|e|eho|ou|ym)|letit\\w*|v letech|zestarl\\w*', '75 let'],
  ['(?:nej)?mlad(?:y|a|e|eho|ou|ym|si|siho|icky|icka|istv\\w*)|mladik\\w*|mlad(?:enec|ence|enka|enku|ice)|divk\\w*|divc(?:e|ina|inu)|divenk\\w*|hol(?:ka|ku|ky|kou)|slecn\\w*|jinoch\\w*|teenager\\w*|puberta\\w*|student\\w*|panna|dospivajic\\w*', '20 let'],
  ['zensk(?:a|e|ou|y)|zenstejsi|zzenstil\\w*|krivk\\w*|s krivkami|smysln(?:a|e|ou)(?! rt)|svudn\\w*|sexy', 'široké boky, ploché břicho, trochu mohutný hrudník, trochu jemný obličej'],
  ['muzn(?:y|a|e|ou|eho)|muzsk(?:y|a|e|ou|eho)|chlapsk(?:y|a|e|ou|eho)', 'trochu široká ramena, široká čelist, trochu výrazná brada'],
  // kdo to je: pohádka a fantasy
  ['trpas(?:lik|lic)\\w*|permonik\\w*', 'zavalitá postava, velmi malá postava, krátké nohy, velká hlava, bambulatý nos, dlouhé husté vousy'], ['skrit(?:ek|k)\\w*|hobit\\w*|hobbit\\w*|pulcik\\w*|sotek|sotk\\w*|raras\\w*|gnom\\w*', 'nejmenší postava, velké uši, trochu špičaté uši, bambulatý nos, kudrnaté vlasy'],
  ['(?:temn\\w* )(?:elf|elfk)\\w*|drow\\w*', 'štíhlá vysoká postava, špičaté uši, mandlové oči, jemný obličej, dlouhé bílé vlasy, šedá kůže, červené oči'],
  ['(?:pul|polo)elf\\w*', 'štíhlá postava, trochu špičaté uši, trochu jemný obličej'], ['elf(?:a|em|ove|i|ka|ku|ky|kou|sky|ska|ske|skeho|ovi)?|vila|vily|vilou|vili|rusalk\\w*|nymf\\w*', 'štíhlá vysoká postava, špičaté uši, mandlové oči, jemný obličej, dlouhé rovné vlasy'],
  ['(?:pul|polo)(?:ork|skret|orc)\\w*', 'svalnatá postava, trochu drsný obličej, široká čelist, trochu špičaté uši, zelená kůže'], ['(?:skuruthaj|skret|ork|orc)(?!id)\\w*', 'velmi svalnatá postava, drsný obličej, široká čelist, plochý nos, špičaté uši, zelená kůže, holá hlava'],
  ['goblin\\w*|gobl\\w*', 'nejmenší postava, hubená postava, velké uši, špičaté uši, dlouhý špičatý nos, zelená kůže, žluté oči, holá hlava'], ['trol\\w*|troll\\w*|zlobr\\w*|ogr\\w*', 'obrovská postava, velké břicho, malá hlava, drsný obličej, velký bambulatý nos, dlouhé ruce, šedá kůže, holá hlava'],
  ['upir\\w*|vampyr\\w*|nosferat\\w*', 'štíhlá postava, porcelánová kůže, červené oči, výrazné lícní kosti, propadlé tváře, černé vlasy dozadu'], ['cert\\w*|dabel\\w*|demon\\w*|satan\\w*|ifrit\\w*', 'svalnatá postava, červená kůže, špičaté uši, zalomené obočí, kozí bradka, žluté oči, černé vlasy'],
  ['carodejnic\\w*|jezibab\\w*|bosork\\w*|baba jaga', 'hubená postava, dlouhý orlí nos, špičatá brada, propadlé tváře, dlouhé rozcuchané šedivé vlasy'], ['(?:carodej|kouzelni[kc]|mag|druid|merlin|gandalf|krakonos|mikulas)\\w*', 'dlouhé bílé vlasy, krakonošovy vousy, husté obočí'],
  ['viking\\w*|barbar\\w*|severan\\w*|seversk\\w*|german\\w*', 'statná postava, dlouhé blond vlasy, plnovous, modré oči, bledá kůže'], ['valkyr\\w*|amazonk\\w*|bojovnic\\w*|valecnic\\w*', 'vysoká atletická postava, dlouhé vlasy'],
  ['valecni\\w*|bojovni\\w*|rytir\\w*|zoldak\\w*|zoldner\\w*|gladiator\\w*|vojak\\w*|strazc\\w*|strazn\\w*|kovar\\w*|drevorubec|drevorubc\\w*', 'svalnatá postava, široká ramena'], ['mnich\\w*|mnissk\\w*', 'tonzura'],
  ['pirat\\w*', 'opálená kůže, dlouhé rozcuchané vlasy, strniště'], ['princezn\\w*|kraloven\\w*|kralovn\\w*', 'štíhlá postava, jemný obličej, dlouhé vlasy'], ['zebrak\\w*|bezdomov\\w*|tulak\\w*|poustevni\\w*', 'hubená postava, rozcuchané dlouhé vlasy, rozcuchané vousy, propadlé tváře'],
  ['klaun\\w*|sas(?:ek|ka|kem)', 'bambulatý nos, červené kudrnaté vlasy, bílá kůže, červené rty, široká ústa'], ['robot\\w*|golem\\w*', 'statná postava, hranatý obličej, šedá kůže, holá hlava'],
  ['kocic\\w* (?:zena|clovek)|kockodlak\\w*', 'špičaté uši, šikmé oči, zelené oči'], ['vlkodlak\\w*', 'svalnatá postava, špičaté uši, jantarové oči, plnovous, srostlé obočí, rozcuchané vlasy'], ['hulk\\w*', 'obrovská svalnatá postava, zelená kůže'],
  // původ: jen barva kůže a vlasů
  ['cernos\\w*|afri(?:can|cank)\\w*', 'tmavá kůže, kudrnaté černé vlasy'], ['mulat\\w*|michan(?:ec|ka|ku)', 'snědá kůže, kudrnaté vlasy'], ['beloch\\w*|beloska|belosk\\w*', 'bledá kůže'], ['asiat\\w*|asijsk\\w*', 'mandlové oči, rovné černé vlasy'],
  ['indian\\w*|indick\\w*|ind|indk\\w*|arab\\w*|jizan\\w*|span(?:el|elk)\\w*|ital(?:ka|ku|ky|ove)?\\w*|latino\\w*|rom(?:ka|ove)?', 'snědá kůže, černé vlasy'], ['skandinav\\w*|sved(?:ka|ku)?|nor(?:ka|ku)?', 'bledá kůže, blond vlasy, modré oči'], ['albin(?:ka|ku|a|em|ovi)?', 'bílá kůže, bílé vlasy, červené oči'],
  // vlasy a vousy jako člověk
  ['blond(?:yn|ynk|ynec|ynk)\\w*|blondat\\w*|blondak\\w*|plavovlask\\w*|zlatovlask\\w*', 'blond vlasy'], ['brunet\\w*|hnedovlask\\w*', 'hnědé vlasy'], ['cernovlask\\w*|cernovlas(?:ek|ka)', 'černé vlasy'], ['zrzk\\w*|zrzoun\\w*|zrzek|ryzovlask\\w*', 'rezavé vlasy'],
  ['kudrnac\\w*|kudrnack(?:a|u)', 'kudrnaté vlasy'], ['plesoun\\w*|plesatec|plesatc\\w*|holohlavec|holohlavc\\w*', 'holá hlava'], ['vousac\\w*|fousac\\w*|bradac\\w*', 'plnovous'], ['vousat\\w*|fousat\\w*|bradat\\w*', 'plnovous'], ['knirat\\w*|knirac\\w*', 'knír'],
  ['vlasat\\w*|vlasac\\w*|hippie\\w*|hipik\\w*|hippi\\w*|metalis\\w*|mani(?:cka|cky)', 'dlouhé vlasy'], ['hipster\\w*', 'podhol, plnovous'], ['metrosexual\\w*', 'ulízané vlasy'], ['rastaman\\w*|rasta', 'dredy'], ['chlupat\\w*', 'husté vlasy, husté obočí'],
  // rysy v jednom slově
  ['nosat\\w*|nosac\\w*|nosal\\w*', 'velký nos'], ['usat\\w*|uchat\\w*|usac\\w*|usak\\w*', 'velké odstávající uši'], ['okat\\w*|velkook\\w*', 'velké oči'], ['rtat\\w*|pyskat\\w*|hubat\\w*', 'plné rty, široká ústa'], ['krkat\\w*|bycisij\\w*', 'silný krk'],
  ['zubat\\w*|zubic\\w*', 'široká ústa'], ['tvarnat\\w*|tvarat\\w*|lice?nat\\w*', 'plné tváře'], ['celat\\w*', 'vysoké čelo'], ['sikmook\\w*|kocicook\\w*', 'šikmé oči'], ['krivonos\\w*', 'orlí nos'], ['bledolic\\w*|bezkrevn\\w*(?! rt)', 'bledá kůže'], ['ruzolic\\w*|cervenolic\\w*', 'růžová kůže, plné tváře'],
  ['prsak\\w*|prsacek', 'zdvižený nos'], ['skob(?:a|u|ou|y) (?:misto nosu|v obliceji)', 'orlí nos'], ['bambul(?:e|i) (?:misto nosu|na nose)', 'bambulatý nos'], ['podbradek|podbradk\\w*|lalok\\w*|dve brady', 'dvojitá brada, silný krk'],
  ['dolic(?:ek|k\\w*)(?: (?:ve|v|na) tvar\\w*)?', 'plné tváře, koutky nahoru'], ['kruhy pod oc\\w*|vacky pod oc\\w*', 'zapadlé oči'], ['pletk\\w*|teter\\w*', 'plné tváře'], ['bez krku', 'krátký krk'], ['bez brady', 'ustupující brada'], ['bezzub\\w*', 'zapadlá ústa'],
  // nálada a dojem
  ['usmev|usmevem|usmeve\\w*|usmev(?:av|aj)\\w*|usmat\\w*|rozesmat\\w*|usmiva\\w*|smeje|smejic\\w*|vesel(?:y|a|e|ou|eho)|stastn(?:y|a|e|ou)|radostn\\w*', 'usměvavá ústa'],
  ['smutn(?:y|a|e|ou|eho)|zarmoucen\\w*|nestastn\\w*|melancholick\\w*|sklicen\\w*', 'smutné oči, koutky dolů'], ['(?:za)?mrac\\w*|mrzut\\w*|prisn(?:y|a|e|ou|eho)|nastvan\\w*|vztekl\\w*|rozzloben\\w*|nasupen\\w*|nevrl\\w*|vazn(?:y|a|e|ou|eho)|zlostn\\w*', 'přísný výraz, zalomené obočí'],
  ['unaven(?:y|a|e|ou|eho)|ospal\\w*|vycerpan\\w*|znaven\\w*|nevyspal\\w*', 'přivřené oči, trochu zapadlé oči'], ['prekvapen\\w*|vydesen\\w*|vystrasen\\w*|vyjeven\\w*|udiven\\w*', 'vykulené oči'],
  ['(?:nej)?(?:kras|hez|pek|nadher|prekras|puvab|atraktiv|sarmant|pohled|uzas|rozkos|pritazliv|roztomil|spanil|slic)(?:n|k|c)?(?:y|a|e|ou|eho|ym|ejsi|i|si)|hezoun\\w*|krasa(?:vec|vice)|krask\\w*|fesak\\w*|model(?:ka|ku|kou)?', 'trochu jemný obličej, trochu výrazné lícní kosti, trochu plné rty'],
  ['osklivy?\\w*|skared\\w*|hnusn\\w*|ohyzdn\\w*|osklivec|ohav\\w*|hrozn(?:y|a)|desiv\\w*|strasliv\\w*|prisern(?:y|a)', 'drsný obličej, velký nos, odstávající uši'], ['drsn(?:y|a|e|ou|eho)|drsnak\\w*|hrub(?:y|a|e|ou|eho)|surov(?:y|a|e|ou|eho)|tvrd(?:y|a|e|ou|eho)|hrozive?\\w*|rvac\\w*', 'drsný obličej'],
  ['nezn(?:y|a|e|ou)|jemn(?:y|a|e|ou)|krehk(?:a|y|e|ou)|andel\\w*', 'jemný obličej'], ['nemocn(?:y|a|e|ou|eho)|chur\\w*|neduziv\\w*|umirajic\\w*|chradnouc\\w*', 'hubená postava, bledá kůže, zapadlé oči, propadlé tváře'], ['opil\\w*|opilec|alkoholi\\w*|ozral\\w*', 'růžová kůže, bambulatý nos, přivřené oči'],
  ['(?:prumern|obycejn|normaln|nenapadn|bezn|nevyrazn|fadn)(?:y|a|e|eho) (?:clovek|muz|zena|chlap)\\w*', ''], ['mrtv(?:y|a|e|ou)|mrtvol\\w*|nemrtv\\w*', 'šedá kůže, vychrtlá postava, bílé oči'], ['slep(?:y|a|e|ou|ec)', 'bílé oči'],
].map(([re, text]) => ({ re: w(re), text }));
// Slova z MEANINGS, která mají jiný význam u konkrétní části těla: „smutné oči“, „mladá tvář“, „jemný nos“.
// platí, jen když je nezná podstatné jméno, ke kterému patří.

// Slova bez významu pro vzhled.
export const FILLER = w('je|jsou|jsem|jsi|byl\\w?|bude|budou|by|bych|aby|at|ma|mam|maji|mel\\w?|mit|majici|dej|dat|udelej|vytvor\\w*|nakresli|namaluj|predstav|chci|chtel\\w*|prosim|potrebuji|to|ten|ta|te|tento|tato|toto|on|ona|ono|jeho|jeji|jejich|mu|ji|jemu|svuj|svoj\\w*|sve|sveho|svemu|svou|svym|svymi|jeden|jedna|jedno|jedne|nejak\\w*|takov\\w*|taky|take|tez|jeste|uz|jiz|pry|asi|zhruba|okolo|kolem|skoro|temer|takrka|jako|coby|ze|z|v|ve|k|ke|u|o|na|do|od|po|pres|pri|pro|pod|nad|za|pred|mezi|kde|kdyz|jak|tak|tedy|vlastne|proste|jen|jenom|pouze|prece|celkove|celkovy|cely|celou|barv\\w*|zbarven\\w*|obarven\\w*|nabarven\\w*|odstin\\w*|nadech\\w*|tvar(?:ovan\\w*|u)?|typ(?:u|em)?|druh\\w*|styl\\w*|spicka|spicku|spickou|spicky|hrbet|hrbetem|hrbetu|koren\\w*|kridla|linie|linii|delk\\w*|velikost\\w*|sirk\\w*|vysk\\w*|vah\\w*|vaz(?:i|ici)|mer(?:i|ici)|nosi|nosici|vypad\\w*|pusobi\\w*|zda|zdaji|ostrihan\\w*|strizen\\w*|ostrizen\\w*|(?:s|z)cesan\\w*|posazen\\w*|umisten\\w*|vlasov\\w*|obcas|vzdy|casto|trosicku|pomerne|zivot\\w*|sahaj\\w*|padaj\\w*|spadaj\\w*|rostl\\w*|rostouc\\w*|zvlastn\\w*|typick\\w*|charakteristick\\w*|vlastn\\w*|navic|zaroven|prave|presne|ktery\\w*|ktera|ktere|kterou|jehoz|jejiz|jejichz|hlavne|predevsim|nahore|uprostred|vepredu|vzadu|dole|stran\\w*|let|roku|stredni\\w*|vek\\w*|dospel\\w*|zastrcen\\w*|fantasy|rpg|postave|vsak|s|se|byt|bejt|velikosti|mirny?|ni|nim|nej|aspon|alespon|prakticky|vzrustem|kus|dva|dve|obe|oba|par|pripadne|ohledne|si|sebe|rad[aio]?|radeji|nejradeji|obvykle|vetsinou|zpravidla');
// Vlastnosti, které samy nic nemění, ale smějí stát u jakékoli části těla.
export const NEUTRAL = /^(leskl|lesknouc|hebk|zdrav|cist|hladk|sametov|hedvabn|pekn|krasn|hezk|nadhern|uzasn|mekk|prijemn|zajimav|neobvykl|dokonal|prekrasn|pevn|such|lidsk|poradn)(y|a|e|ou|eho|ych|ym|ymi|yma)$/;

// Věci, které postava zatím neumí. Přídavná jména k nim patří s nimi: „černý plášť“ nemá obarvit vlasy.
export const THINGS = w('jizv\\w*|bryl\\w*|brejl\\w*|monokl\\w*|tetovan\\w*|nausni\\w*|piercing\\w*|pih(?:y|a|u|ami|ou|ama)|pihovat\\w*|vrask\\w*|znamenk\\w*|bradavic\\w*|akn\\w*|uhr(?:y|u|ami|ovit\\w*)|klobouk\\w*|kapuc\\w*|kapi\\w*|cepic\\w*|helm\\w*|prilb\\w*|korun(?:a|u|ou|ka|ku|kou)|celenk\\w*|brneni\\w*|zbroj\\w*|satr?(?:y|u|ech)|saty|satech|obleceni\\w*|obleci\\w*|oblek\\w*|hab(?:it|itu)|rob(?:a|e|u|ou)|rouch\\w*|mec(?:e|em|i|ik)?|dyk\\w*|seker\\w*|kladiv\\w*|luk(?:em|u)?|kop(?:i|im)|stit\\w*|hul|hol[ei]|holi|bot(?:y|ami|ama|u)|kabat\\w*|plast\\w*|kosil\\w*|kalhot\\w*|sukn\\w*|rukavic\\w*|opas(?:ek|k\\w*)|zub(?:y|u|ama|ech)?|tesak\\w*|ki?l[yu](?!k)\\w*|rohy|rohama|roh|rohu|kridl\\w* na zadech|ocas\\w*|kopyt\\w*|prst\\w*|dlan\\w*|neht\\w*|drap\\w*|chodidl\\w*|chlup\\w*|ochlupen\\w*|hlas\\w*|lic(?:eni|idl\\w*)|make-?up\\w*|ras(?:y|ami|ama)|oblicejov\\w* masce|mask\\w*|paska|pask\\w*|sper\\w*|snur\\w*|nahrdelnik\\w*|prsten\\w*|naramk\\w*|stuh\\w*|maslick\\w*|masli|protez\\w*|bereln\\w*|hrb(?:em|u|a)?|hrbac\\w*|jednook\\w*|jednoruk\\w*|jednonoh\\w*|chrom\\w*|kulhav\\w*');
export const TRAITS = w('chytr\\w*|moudr\\w*|hloup\\w*|hodn(?:y|a|eho|ou)|zl(?:y|a|eho|ou)|odvazn\\w*|statecn\\w*|zbabel\\w*|lin(?:y|a)|pracovit\\w*|lstiv\\w*|prohnan\\w*|tajemn\\w*|zahadn\\w*|bohat(?:y|a|eho)|chud(?:y|a|eho)|slavn\\w*|klidn\\w*|nervozn\\w*|zjizven\\w*|vrascit\\w*|vraskovit\\w*|shrben\\w*|ciz(?:inec|ince|inka|inku)|pratelsk\\w*|laskav\\w*|krut\\w*|rychl\\w*|pomal\\w*|obratn\\w*|nemotorn\\w*|charismatick\\w*|sebevedom\\w*|plach\\w*|stydliv\\w*|hrd(?:y|a|eho|ou)|arogantn\\w*|cestn\\w*|nebezpecn\\w*|zkusen\\w*|mil(?:y|a|eho|ou)|sympatick\\w*|lov(?:ec|ce|cem|kyne)|hospodsk\\w*|uredni\\w*|namorni\\w*|kup(?:ec|ce|cem)|obchodni\\w*|sedla(?:k|ka|kem)|rolni\\w*|farmar\\w*|ucitel\\w*|kuchar\\w*|zlodej\\w*|kral(?:e|em)?|knez(?:e|em|ka|ku)?|doktor\\w*|lekar\\w*|delni\\w*|remeslni\\w*|rybar\\w*|horni[kc]\\w*|slechtic\\w*|basni\\w*|umel(?:ec|ce|cem|kyne)|zpeva\\w*|herec|herc\\w*|hereck\\w*|ved(?:ec|ce|cem|kyne)|policist\\w*|cestovatel\\w*|dobrodruh\\w*');
