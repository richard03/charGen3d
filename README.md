# charGen3d

Lokální editor 3D postav v Three.js. Vzhled určuje český popis a posuvníky. Příkazy k pohybu mají vlastní pole pod scénou.

## Spuštění

V adresáři projektu spusťte `npm ci` a pak `npm run dev`. Testy spustíte přes `npm test`, běží souběžně. Rychlou kontrolu asi za minutu udělá `npm run test:fast`, který vynechá simulace látky. Jen některé testy pustí třeba `node tests/run_all.mjs hair scene`. Produkční verzi vytvoří `npm run build` a místní náhled spustí `npm run preview`.

## Moduly

Postava (i s chováním), oblečení, scéna a jejich společné funkce jsou samostatné balíčky v `packages/`, které jde použít i v jiných projektech. Náhodné generátory jsou ve složce `generators/`, každý v samostatném souboru. Uživatelské rozhraní je v `app/`. Závislosti a ukázky použití popisuje [packages/README.md](packages/README.md).

Součástí aplikace nejsou dvě složky, které slouží jen při vývoji:

- `tools/`: nástroje spouštěné na počítači vývojáře, tedy kontrolní snímky z Chromu (`compare_faces.mjs`), výroba předloh z portrétů (`portraits/`), příprava vzorů látek (`prints/`) a ukládání hlášených problémů (`reports/`).
- `tests/`: testy, všechny najednou je pouští `tests/run_all.mjs`.

Kód je v JavaScriptu. Co balíčky a generátory nabízejí v `index.js`, má popis podle standardu JSDoc včetně typů; společné typy (`Character`, `Groom`, `Piece`…) jsou v souborech `src/types.js`. Že popisy odpovídají kódu, kontroluje TypeScript: `npm run typecheck`, nebo v rámci testů `tests/types.mjs`. TypeScript nic nepřekládá a aplikace ho za běhu nepotřebuje.

Funkce, kterou za běhu potřebuje víc balíčků, patří do `packages/common`, ne do `tools/`.

## Scéna

Aplikace se otevře na záložce **Scéna**, kde stojí Adam, Barbora, Cyril, David a Eva s náhodným vzhledem, oblečením a chováním. Křížek vedle jména postavu ze scény odebere. Tlačítko **Přidat postavu** se zeptá na jméno a přepne na záložku **Postava**, kde se nová postava upravuje. Záložky Postava a **Hlava** vždy upravují postavu vybranou na scéně a změny se po návratu na scéně projeví. Každá postava má vlastní historii kroků zpět.

Vybraná postava jde na místo, kam na podlaze kliknete. Po dvojkliku tam běží. Příkaz „běž“ ji rozběhne rovně, dokud neřeknete „stůj“ nebo nenarazí na překážku. Když za běhu kliknete jinam, bez zastavení zatočí a doběhne tam. Otočí se jedním krokem: hlava jde napřed a stojná noha se protočí na špičce. Před chůzí je otočení součástí vykročení. Chůze i běh vycházejí z veřejných měření skutečných lidí (`packages/character/src/behavior/gait.js`): odvíjení chodidel, ohyb kolen a pohyb pánve se mění s délkou kroku. Při běhu tempo a styl chůze neplatí. Kulhání, belhání, vrávorání a nálada běh zpomalují nebo mění.

Pole **Scéna (JSON)** popisuje celou scénu a jde upravovat. V seznamu `characters` má každá postava jedinečné jméno `name`, místo `position` (`x` a `z` v metrech od středu), natočení `rotation` ve stupních a úplný vzhled `config` ve stejném tvaru jako JSON postavy. Smazáním položky postava ze scény zmizí. Scéna se mezi spuštěními neukládá, zkopírujte si ji z tohoto pole.

V pravém panelu je nahoře JSON scény a pod ním dvě karty. **Postavy** mají seznam postav a tlačítka **Načíst TXT/JSON**, **Uložit JSON** a **Export GLB** pro vybranou postavu. **Nastavení** má počty trojúhelníků, povrch, světlo a síť polygonů. Platí pro scénu i pro záložky Postava a Hlava, stejně jako styl obrazu vpravo nahoře na scéně. Nikam se neukládá. Příkazy pro vybranou postavu jsou dole uprostřed.

## Postava a Hlava

Na obou záložkách je vlevo nahoře textový popis celé postavy a vpravo nahoře její přesná konfigurace v JSON, kterou jde upravovat. Záložka **Postava** má tělo, oblečení, chování, kostru a příkazy. Záložka **Hlava** má obličej, vlasy s vousy, barvy a předlohy. Věk a barva kůže mění tělo i obličej, proto jsou na obou. Kliknutí na otevřenou záložku vrátí výchozí pohled.

Na záložce Hlava je vidět hlava zblízka a kamera se jí drží, i když se změní výška postavy. Postava tam jen rovně stojí a dýchá: nechodí, nerozhlíží se, nehrbí se ani neplní příkazy (`still` v `brain.js`). Z chování se projeví jen výraz podle nálady. Nastavené chování se tím nemění, na ostatních záložkách platí dál.

## Hlášení problémů

Při `npm run dev` je na záložkách Postava a Hlava vpravo nahoře tlačítko **Nahlásit problém**. Vyfotí postavu z aktuálního pohledu, obličej a celou postavu zepředu a z boku, zeptá se, co je špatně, a uloží hlášení jako složku do `chyby/nahlášeno`. Je v ní popis, JSON postavy, snímky a přesný stav (póza, kamera, styl, verze kódu).

Claude Code pak na „oprav nahlášené chyby“ hlášení vyřídí podle `.claude/skills/oprav-chyby`. Opravená přesune do `chyby/opraveno` se snímky před a po (`porovnání.png`), nejasná do `chyby/k rozhodnutí` s otázkou v `popis.md`. Když oprava nesedí nebo na otázku odpovíte, dopište poznámku do `popis.md` a složku vraťte do `chyby/nahlášeno`. Složka `chyby` není v gitu.

## Hodnocení postav

Při `npm run dev` jsou vpravo nahoře vedle stylu obrazu hvězdičky. Kliknutí ohodnotí upravovanou postavu, na scéně vybranou, a hned se uloží do složky `hodnocení`. Každá postava má jeden soubor; nové hodnocení téže postavy přepíše staré, upravená postava je nová. Složka není v gitu.

Hodnocení mají časem sloužit k ladění náhodných generátorů. Soubor má `stars` (1 až 5), `config` (JSON postavy), `name`, `time`, `version` (verze kódu), `view` (záložka a styl obrazu při hodnocení) a `origin` (jak postava vznikla):

- `origin.generators` jsou použité náhodné generátory v pořadí. Je-li první `character`, je postava celá náhodná a má i `seed` a `text`. Jinak je náhodná jen vyjmenovaná část.
- `origin` je `null`, když postavu naposledy změnil člověk, předloha nebo načtený soubor.

## Vzhled postavy

Zadejte celý popis a potvrďte ho klávesou Enter. Shift+Enter vloží nový řádek. Vynechané vlastnosti se vracejí na výchozí hodnoty. Pro přenos mezi postavami uveďte i pohlaví.

> Žena. Široká ramena, dlouhé vlnité zrzavé vlasy, zelené oči, pihy.

> Muž. Štíhlá postava, krátké černé vlasy, plnovous, hnědé oči.

Věk od 18 do 90 let mění geometrii obličeje a krku, pleť, obočí a vlasy. Vrásky určuje vždy věk. Zvlášť lze nastavit charakter rysů, šedivění a řídnutí vlasů. Výběr **Věk** v levém panelu nabízí 20, 40 a 60 let, jiný věk jde napsat do popisu nebo nastavit posuvníkem. Tlačítko **Auto** vrátí danou vlastnost k výchozímu nastavení podle modelu a věku. Barva vlasů určuje původní odstín. Pro zachování barvy i ve vysokém věku přidejte „bez šedin“.

> Žena. 75 let. Femininní obličej. Hnědé vlasy bez šedin.

Když popis ženy o líčení mlčí, dostane oční stíny a barvu rtů náhodně. Určit je lze slovy „modré oční stíny“ nebo „červené rty“, vypnout slovy „bez líčení“.

Popis uvádí věk v letech a ostatní vlastnosti slovy. Hodnoty posuvníků a vlastní barvy převádí na nejbližší slovní výrazy. Výraz tváře určuje **Nálada** na kartě Chování, směr pohledu a póza jsou dočasné.

**Stavba těla** určuje všechny rozměry postavy. Výška, nohy, paže, ramena, hrudník, břicho a boky jsou modifikátory: přičtou se k ní, takže dlouhé ruce jsou u každé stavby jinak dlouhé a po změně stavby zůstanou dlouhé. Stejně se čte i text („svalnatý muž, úzká ramena“). V JSON a na posuvnících vpravo jsou výsledné rozměry.

- **Zpět a Znovu** procházejí až 80 stavů vzhledu. Mimo vstupní pole fungují také Ctrl/Cmd+Z a Ctrl/Cmd+Shift+Z.
- **Náhodná postava** hned pod popisem vytvoří celou novou postavu i s oblečením a chováním. V poli zůstane krátký popis, ze kterého vznikla. Stejně vznikají i postavy na úvodní scéně.
- **Náhodně generovat** na kartě **Hlava → Obličej** vybere jeden hlavní rys a nejvýše dva doplňkové. Věk, tělo, účes, barvy a oblečení zůstanou stejné.
- **Špičatost uší** má rozsah od −100 (zaoblené) do +100 (mírně špičaté). Nula zachovává původní tvar. Při načtení staršího JSON se hodnota +40 převede na +100 a vyšší hodnoty se omezí na stejné maximum.
- **Uložit TXT** uloží český popis. Po načtení se mohou odstíny a jemné proporce mírně lišit.
- **Uložit JSON** na záložce Scéna zachová přesné hodnoty. **Načíst TXT/JSON** otevře konfiguraci i popis začínající slovem „Muž.“ nebo „Žena.“. Editor rozumí i starším souborům s čísly.
- **Export GLB** uloží aktuální síť, kostru a pózu. Oči a vlasy používají barvy vrcholů. Vlastní shadery pokožky a pramenů, simulace vlasů, animace a editor se nepřenášejí.

## Počet trojúhelníků

Na kartě **Scéna → Nastavení** má tělo, obličej, vlasy s vousy a oblečení vlastní nejvyšší počet trojúhelníků. Platí pro každou postavu zvlášť. Vedle něj je počet, který se právě zobrazuje u vybrané postavy. Tlačítka **Základ**, **1**, **2** a **Plný** nastaví všechny čtyři části najednou. Po spuštění má tělo nejvýš 1 500, obličej 1 500, vlasy s vousy 4 000 a oblečení 4 000 trojúhelníků.

- **Tělo** platí pro kůži, která je vidět. Kůže zakrytá oděvem se nekreslí a do počtu se nepočítá, její trojúhelníky dostane viditelná kůže. Oblečená postava má proto kůži stejně jemnou nebo jemnější než neoblečená.
- **Obličej** je celá hlava včetně očí.
- **Oblečení** má jeden počet pro všechny kusy. Trojúhelníky ubývají nejdřív tam, kde to je nejméně vidět. Při velmi nízkém cíli se počet může zastavit o něco výš, aby se oděvy nerozpadly.
- **Vlasy a vousy** se skládají ze základu a nadstavby (`packages/character/src/hair/detail.js`). Základ je plášť, jádro afra nebo číra a provazce dredů. Sám tvoří celý tvar a strukturu mu dává textura. Nadstavbou jsou prameny a kudrlinky. Při nižším počtu se jich kreslí méně, v pevném pořadí a rovnoměrně po celém účesu, zbylé jsou širší a základ světlejší. Provazce a prameny pak mají i méně článků. Pláty základu se zjednodušují, až když se nevejdou.
- **Vrstvy k sobě:** kůže a oděvy se zjednodušují s ohledem na sebe i na ohnuté pózy. Kde by se po zjednodušení protnuly, zůstane původní společná síť. Od úrovně **Základ** výš to stačí, při cíli kolem 3 000 trojúhelníků pro celé oblečení už mohou vrstvy místy prosvítat.
- Prázdné pole u vlasů a oblečení znamená plný detail.

Nastavení platí pro všechny záložky i pro export GLB. Do JSON se neukládá.

## Jizvy a opotřebené oblečení

Jizva může vést přes oko, po tváři nebo přes ústa, vlevo i vpravo: „jizva přes levé oko“, „jizva na pravé tváři“, „zjizvený obličej“. V JSON jsou to hodnoty `scarEye`, `scarCheek` a `scarMouth` od −1 (vpravo) do 1 (vlevo). Výrazné lícní kosti a hubené tváře vrhají stín do propadlé tváře.

Kusy oblečení kromě spodního prádla mají stav: nové, nebo obnošené. Záplatované kusy ze starších souborů se načtou jako obnošené. Vesta a rukavice mohou mít nýty: „Odřená hnědá vesta s nýty.“ Kalhoty, košile, sukně, tunika, kabát a plášť mohou být kostkované, pruhované, nebo vzorované (s ornamentem) a vesta prošívaná: „Zelený kostkovaný plášť.“ Vzor jen zesvětluje a ztmavuje barvu kusu. Plášť není pruhovaný. Plášť, košile, kabát a tunika mohou mít úzký, střední, nebo široký tkaný lem s propletencem, kosočtverci, nebo úponky: „Zelený plášť se širokým lemem s úponky.“ Lem vede po spodním okraji, manžetách, výstřihu a rozepnutých přednicích (`trims.js`). Motivy jsou překreslené podle středověkých pásů z Cleveland Museum of Art nástrojem `tools/prints/trims.mjs`. Vzory a odřená kůže jsou fotky s licencí CC0 z ambientCG a Poly Haven, zmenšené nástrojem `tools/prints/build.mjs`. Vzor, lem, stav i nýty mění jen povrch, střih zůstává. Do exportu GLB se jizvy, vzor, lem, stav ani nýty nepřenášejí.

## Styl 2D

Aplikace se otevře ve stylu 2D. Platí i pro záložku Scéna (`app/stagePainter.js`): linky se tam ztenčují s dálkou a podlaha je tmavší plocha. Čím menší je postava na obrazovce, tím jednodušší má kresbu: obrys zůstává, oči, obočí, nos a ústa se zvýrazní silnějšími tahy (`farFace` v `face/skin.js`), šrafy a drobné linky přejdou do čistých ploch a barvy se zesvětlí, aby se oddělily od podlahy. Obraz se kreslí o něco větší a zmenší se, hrany jsou proto hladké. Styl přepíná volba vpravo nahoře, platí pro všechny záložky.

Styl 2D (`app/comic.js`) napodobuje komiksový portrét tuší: šedozelené pozadí, tlumené ploché barvy ve třech stupních, a černé stíny s šrafovaným okrajem. Scéna se kreslí dvakrát, jednou jen barvy a jednou jen světlo, stíny a linky se počítají zvlášť. Hlavní světlo jde s pohledem a posuvník **Světlo** ho otáčí. Z podlahy zůstává jen vržený stín. Obočí, horní řasy, vrásky a jizvy se v tomto stylu kreslí tmavými tahy (`inked` v `face/skin.js`), i když jsou chloupky světlé. Oči mají čisté bělmo, sytou duhovku s černým okrajem, odlesk a silnou linku horního víčka, a stín je jen lehce přitlumí (`face/eyes.js`). Linky víček a okraj duhovky mají nejmenší tloušťku danou v bodech obrazu, aby oči nezanikly ani u celé postavy. Do exportu GLB se styl nepřenáší. Kontrolní snímky vytvoří například `node tools/compare_faces.mjs --hair="mikádo|dredy"`.

Tvář má ve stylu 2D navíc kresbu: tahy a stíny z 92 kreslených portrétů, uložené jako poměr k barvě pleti (`face/drawn.js`, atlas `face/drawn.png`). Má šest dílů: obočí, oči, nos, tváře, čelo a okolí úst. Díly z různých předloh jdou míchat, drží se tvaru obličeje i mimiky a sedí na každou pleť. Náhoda je vybírá podle pohlaví a věku, ručně se volí na kartě **Hlava → Obličej** výběry **Textura …** u čela, očí, nosu, úst a lící. Popisky (`face/looks.js`) říkají, jak kresba vypadá („Tázavé obočí“, „Kočičí řasy“). Popis kresbu nejmenuje, v JSON je v objektu `drawing` (chybějící díl = bez kresby). Nakreslené obočí zakryje to nastavené, proto změna obočí na kartě **Vlasy** Texturu obočí vypne. Starší soubory zůstanou bez ní. Ostatní styly ani GLB ji nepoužívají. Kontrolní snímky vytvoří `node tools/compare_faces.mjs --drawn`.

## Rytina a rastr

Oba styly (`app/crafts.js`) vycházejí ze stylu 2D: převezmou jeho plochy, stíny, obrysy i kresbu tváře a jen jinak dokončí obraz. Platí pro všechny záložky, do exportu GLB se nepřenášejí.

- **Rytina** připomíná mědirytinu z 18. století: tmavá barva na nažloutlém papíře. Přes celou obrazovku vedou rovné šikmé linky, tmavší místo je má tlustší, světlejší tenčí. Linky stojí, i když se postava hýbe.
- **Rastr** napodobuje čtyřbarvotisk na novinovém papíře. Azurová, purpurová a černá sdílejí jednu pravidelnou síť bodů natočenou o 15°, žlutá má vlastní bez natočení. Čtyři různé úhly jako v tiskárně skládaly v plochách rušivé růžičky. Tmavší plochy jsou slabě podbarvené. Body jsou stejně daleko od sebe a sytost drží jen jejich velikost. Obrysy a rysy tváře se tisknou zesílenou plnou černou linkou, aby mezi body nezanikly, a soutisk barev je o chlup posunutý. Síť stojí, i když se postava hýbe.

## Postavy podle předloh

Výběr **Hlava → Obličej → Předloha** nabízí 92 postav vymodelovaných podle kreslených portrétů (`generators/portraits.js`). Nastaví tvář, vlasy, vousy, barvy i kresbu, oblečení a chování nechá. Náhodné generátory z těchto postav vycházejí: vezmou jednu, přimíchají podobnou a pozmění ji (`generators/blend.js`). Část postav vzniká dál jen ze slov. Postup výpočtu z portrétů popisuje `tools/portraits/README.md`.

Kvůli předlohám přibyl **Sklon profilu** („ustupující profil“, „předsunutý profil“) a **Podbradek** („dvojitá brada“). U vlasů přibyl cop přes rameno, vlasy za ušima a volné pramínky. Culík, cop a drdol může mít i muž, dva culíky a cop kolem hlavy jen žena. Šediny začínají na spáncích.

Vrásky a strniště se ve stylu 2D kreslí tahy podle postavy (`face/strokes.js`). Vrásky sílí s věkem a s náladou: naštvaná postava se zamračí, vyděšené se zvlní čelo, unavená má kruhy pod očima. Úsměv čáry kolem úst schová. Strniště tvoří krátké tahy tam, kde vousy rostou, z dálky splynou v tón. Nic se nenastavuje ani neukládá, stačí věk, nálada a vousy. Kontrolní snímky vytvoří `node tools/compare_faces.mjs --moods` v adresáři `dist/moods`.

## Oblečení

V režimu **Slova** se spodní prádlo ovládá jako celek. Muž má ve výchozím stavu spodky, žena navíc rovný ovin hrudníku bez ramínek. V režimu **Detaily** lze oba kusy nastavit zvlášť. Starší popisy s výrazy „prsní pás“ a „prsní ovin“ zůstávají platné.

Příklady popisu postavy

- Žena. Modré spodní prádlo. Bílá košile s krátkými rukávy. Dlouhá zelená sukně. Černé boty.
- Muž. Hnědé široké kalhoty ke kolenům. Černé rukavice bez prstů.
- Žena. Dlouhý rozepnutý zelený kabát se stojatým límcem. Košile. Kalhoty. Vysoké boty.
- Muž. Opasek s měšcem. Přilba. Plátová zbroj. Modrá prošívanice. Kalhoty. Vysoké boty.
- Muž. Krátká prošívanice. Plátová zbroj bez plátů na nohou. Kalhoty. Boty.
- Žena. Prošívanice ke kolenům. Kroužková košile do půli stehen. Kroužková kukla. Kalhoty.
- Červený plášť. Kroužková košile. Černý klobouk se širokou krempou.

Výčet svrchních kusů ponechá výchozí prádlo. Vynechat ho lze slovy „bez spodního prádla“. Pro prázdný šatník použijte „bez oblečení“.

Materiál zatím nejde zvolit, každý druh oblečení má svůj. Slovo jako „vlněná“ v popisu nic nezmění a editor na to upozorní, materiál ve starších souborech se přeskočí.

Pořadí vrstev určuje typ oděvu. Pod rozepnutou vestou nebo kabátem je vidět spodní vrstva. V **Detailech** lze u kabátu zvolit délku, zapínání a malý stojatý límec. Košile může mít u krku malý nebo velký rozparek a malý stojatý límec („Modrá košile nad kolena s velkým rozparkem a stojatým límcem.“). Sahá nad pupek, do pasu, přes boky, nebo nad kolena; nejdelší má od pasu volné šosy. Pod sukní se zastrčí. Prošívanice a kroužková košile mají délku do pasu, přes boky, do půli stehen, nebo ke kolenům. Na hlavě může být buď klobouk, nebo přilba. Přilba je kónická s nánosníkem, železný klobouk s krempou, nebo kroužková kukla, která schová vlasy a nechá volný obličej.

Plátová zbroj se skládá z tuhých plátů, které se měří podle těla i vrstev pod nimi. Díly na ramenou, loktech, kolenou a v pase se při pohybu otáčejí jako celek, ohbí kloubů zůstává volné. **Rozsah** má tři varianty. **Kyrys** je jen prsní a zádový plát s nákrčníkem. **Trup a paže** přidá šorc, pláty na pažích a mohutné nárameníky. **Plná zbroj** navíc kryje nohy. Mužský prsní plát má tvar husích prsou, nejvíc vpředu je těsně nad pasem. Ženský je nejhlubší v úrovni prsou a pod nimi se zužuje k břichu. Zpředu se oba od hrudi k pasu zužují. Průramky jsou vpředu hluboko vybrané, aby šly paže dopředu, a odkryté místo kryje přední křídlo nárameníku. To leží na kyrysu zvenku. Nárameník sleduje zvedání paže, ale neotáčí se s ní kolem její osy. Nákrčník leží vpředu i vzadu přímo na kyrysu. Pláty na stehnech a holeních kryjí předek a boky, vzadu jsou otevřené a drží je vodorovné kožené řemínky s přezkou, dva na stehně a dva na holeni. Opasek se zapíná na horní lamelu šorcu, u samotného kyrysu na jeho spodní okraj. S pláty na nohou stojí a chodí postava rozkročeněji. Svěšené ruce drží ve zbroji dál od těla. Při limitu polygonů se pláty ředí po celých řadách a sloupcích, aby jejich okraje zůstaly čisté. Dlouhou košili zbroj zkrátí, aby nekoukala zpod šorcu. Po sejmutí pokrývky hlavy se obnoví původní účes.

JSON ukládá do seznamu `outfit` jednotlivé kusy, jejich přesnou barvu a volby střihu. Starší soubory bez seznamu dostanou výchozí prádlo, prázdné pole zůstane prázdné. GLB zachová geometrii oděvů, barvy a vazbu na kostru. Simulace látky a detaily materiálu vykreslované shaderem zůstávají v editoru.

Volné části sukně, tuniky, košile, prošívanice, kroužkové košile, kabátu a pláště reagují na pohyb postavy a gravitaci. Sukně a šosy ostatních kusů se při oblečení ušijí z rovné látky širší než boky, takže se samy složí do záhybů; vycpaná prošívanice se skládá nejméně. V pohybu je nese několik desítek svislých pramenů s vahou a tlumením a jejich síť se při limitu polygonů ředí po celých řadách. Opasek látku stáhne a vrchní šosy leží vždy vně těch spodních. Chůzi, běh a dřep kontroluje `node tests/drape.mjs`. Plášť se počítá jako celý kus látky zavěšený u krku (`packages/clothes/src/cape.js`): opírá se o ramena, paže, záda i vrstvy pod sebou, při běhu vlaje dozadu a po zastavení se uklidní. Na začátku gesta se podle plánovaného pohybu každé paže odhrne příslušný cíp. Látka obejde rameno zvenku a při nápřahu před skokem nechá ruce místo i za tělem. Po skončení gesta se cíp vrátí, jakmile je paže dole. Při ručním pózování se plášť řídí pohybem zápěstí. Průnik paže při gestech na obou kostrách a se všemi třemi polohami spony hlídá `node tests/cape.mjs`. Kde se volné vrstvy pod pasem v pohybu přece jen protnou, vykreslí se ta vrchní; platí to pro všechny druhy oděvu bez zvláštního nastavení (`packages/clothes/src/priority.js`). Při rychlém pohybu nebo v krajních pózách může látka místy pronikat tělem či jinou vrstvou. Příkaz `npm test` kontroluje mimo jiné průniky po ustálení látky v sedmi pózách. Příkaz `node tools/compare_faces.mjs --clothes` s místním Chromem vytvoří srovnávací snímky v `dist/clothes`. Pro svrchní oděvy použijte `node tools/compare_faces.mjs --outer`. Snímky obou modelů ze čtyř stran najdete v `dist/outer`.

## Chování

Záložka **Chování** určuje, náladu (výraz tváře, držení těla, tempo i neklid), jak postava plní příkazy (tempo a styl chůze, kulhání, belhání nebo vrávorání, držení těla) a co dělá bez nich (kam dá ruce, jak je neklidná, jestli se rozhlíží, přechází nebo toulá). Příkaz má vždy přednost. Po jeho splnění postava pár sekund počká a vrátí se ke své činnosti, po „stůj“ počká déle.

> Starý nervózní muž, kulhá na levou nohu. Ruce za zády.

V JSON je chování v objektu `behavior`. Starší soubory bez něj dostanou výchozí chování. Co je nastavené výslovně, má přednost před náladou. Vlastnosti a jejich slova jsou v `packages/character/src/behavior/behavior.js`, číselné hodnoty pro ladění v `packages/character/src/behavior/manners.js`. Shrbená, unavená a smutná postava má pánev podsazenou a posunutou dopředu a kulatí horní záda, nepředklání se v pase. Kontrolní snímky postojů vytvoří `node tools/compare_faces.mjs "--body=Shrbené držení těla|Unavená"`, úsměv `node tools/compare_faces.mjs --smile` (i s `--2d`).

## Pohyb a kolize

V kartě Kostra lze nastavit pózu ručně. V ostatních kartách pohyb řídí příkazy, například „3 dřepy a pak mávni“. „Běž“ znamená běh, „jdi“ chůzi. „Kotoul“ a „kotoul vzad“ potřebují asi dva metry volného místa, jinak ho postava neudělá. Nový příkaz přeruší chůzi i běh k cíli a pohyby na sebe navazují bez zastavení: z běhu nebo chůze jde postava rovnou do kotoulu, z kotoulu se rovnou rozběhne a směr mění za pohybu. Příkaz s počtem, například „10 dřepů“, se vždycky dokončí a další na něj naváže bez pauzy. Návaznost kontroluje `node tests/flow.mjs`. Paže se při kontaktu s trupem, stehny nebo druhým předloktím odtahují podle zjednodušeného obrysu těla (trup z elips, nohy z kapslí). Poloha kostry se proto může mírně lišit od zadaného úhlu.

Vousy bez copu a nakrouceného kníru jsou hladký objem, prameny se do něj obtisknou jako textura s výškou a směrem (`packages/character/src/hair/painted.js`). Jen asi dvě stě pramenů na okrajích zůstává skutečných.

Vlasy tvoří tisíce úzkých pramenů (`packages/character/src/hair/strands.js`). Každý vyrůstá z kůže, jde ve směru česání, u svázaných vlasů k uzlu, a za vlasovou linií nebo pod čelistí visí. Pod vlasy je tenký tmavší plášť, který kryje kůži a vede pohyb. Kde vlasy a vousy rostou, určuje `areas.js`. Mezi střihy je i sestřih do ztracena, krátce dopředu, sčesané na stranu, ulízané dozadu, drdol na temeni, napůl stažené vlasy, vikingský účes, cop kolem hlavy a copánky u hlavy, mezi vousy podkovovitý knír, tenký knírek a vousy po čelisti.

Vlasy používají vodicí body a trojúhelníky kůže v aktuální póze. Samostatné pružné prameny se od sebe odtlačují. Souvislý plášť rozpuštěných vlasů se řeší jako celek. Rychlá změna pózy nebo překrytí více částí těla může vést k průniku mezi kontrolními body.

## Ověření

Testy pokrývají zpětné čtení popisů, historii, mrkání, kontakt vlasů a paží a pohyb obou koster ve čtyřech sadách proporcí. V prohlížeči lze navíc ověřit materiály, doznění pohybu vlasů ve dřepu, přepínání detailu a otevření GLB v nezávislém prohlížeči.

Pohyb nohou při běhu vychází z veřejných měření běžců (Fukuchi, Fukuchi a Duarte 2017, https://doi.org/10.6084/m9.figshare.4543435).

Původ a licence modelů jsou v [packages/character/src/body/models/LICENSE.txt](packages/character/src/body/models/LICENSE.txt).


### Vizuální kontrola obličejů

Po sestavení projektu spustí `node tools/compare_faces.mjs` lokální Vite a Chrome bez okna. Cestu k prohlížeči lze nastavit proměnnou `CHROME`. Skript ověří posuvníky a uloží do `dist/faces` srovnávací obrázky pro oba modely zepředu, ze tří čtvrtin a z profilu. Varianta `age` ukazuje pleť bez vlasů, `hair` přidává účes, `clay` ukazuje samotný tvar při stárnutí a `character` porovnává charakter rysů. Volitelný první argument určuje jinou výstupní složku. Volby `--hair` a `--beard` uloží do `dist/hair` všechny účesy nebo vousy z nabídky ze tří stran a vypíšou dobu stavby a počet trojúhelníků. Vlastní výběr se zapíše jako `--hair="mikádo|dlouhé kudrnaté vlasy"`, `--zoom` zdvojnásobí políčka, `--male` a `--female` omezí pohlaví.

`node tools/compare_faces.mjs --body` uloží do `dist/bodies` celé postavy různé stavby a s různou polohou rukou. Vlastní popisy zadáte jako `"--body=Mohutná postava|Ruce za zády"`, volba `--close` přiblíží trup a paže.
