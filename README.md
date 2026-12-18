# charGen3d

Lokální editor 3D postav v Three.js. Vzhled určuje český popis a posuvníky. Příkazy k pohybu mají vlastní pole pod scénou.

## Spuštění

V adresáři projektu spusťte `npm ci` a pak `npm run dev`. Testy spustíte přes `npm test`. Produkční verzi vytvoří `npm run build` a místní náhled spustí `npm run preview`.

## Vzhled postavy

Zadejte celý popis a potvrďte ho klávesou Enter. Shift+Enter vloží nový řádek. Vynechané vlastnosti se vracejí na výchozí hodnoty. Pro přenos mezi postavami uveďte i pohlaví.

> Žena. Široká ramena, dlouhé vlnité zrzavé vlasy, zelené oči, pihy.

> Muž. Štíhlá postava, krátké černé vlasy, plnovous, hnědé oči.

Věk od 18 do 90 let mění geometrii obličeje a krku, pleť, obočí a vlasy. V části **Tvar hlavy** lze zvlášť nastavit charakter rysů, vrásky, šedivění a řídnutí vlasů. Tlačítko **Auto** vrátí danou vlastnost k výchozímu nastavení podle modelu a věku. Barva vlasů určuje původní odstín. Pro zachování barvy i ve vysokém věku přidejte „bez šedin“.

> Žena. 75 let. Jemné vrásky, femininní obličej. Hnědé vlasy bez šedin.

Popis uvádí věk v letech a ostatní vlastnosti slovy. Hodnoty posuvníků a vlastní barvy převádí na nejbližší slovní výrazy. Výraz tváře, směr pohledu a póza jsou dočasné.

- **Zpět a Znovu** procházejí až 80 stavů vzhledu. Mimo vstupní pole fungují také Ctrl/Cmd+Z a Ctrl/Cmd+Shift+Z.
- **Náhodná postava** vytvoří novou kombinaci rysů pro zvolené pohlaví.
- **Uložit TXT** uloží český popis. Po načtení se mohou odstíny a jemné proporce mírně lišit.
- **Uložit JSON** v panelu Model zachová přesné hodnoty. **Načíst TXT/JSON** otevře konfiguraci i popis začínající slovem „Muž.“ nebo „Žena.“. Editor rozumí i starším souborům s čísly.
- **Export GLB** uloží aktuální síť, kostru a pózu. Oči a vlasy používají barvy vrcholů. Vlastní shadery pokožky a pramenů, simulace vlasů, animace a editor se nepřenášejí.

## Spodní prádlo

Výchozí muž má lněné spodky, žena také jednoduchý lněný ovin kolem hrudníku bez ramínek. Starší označení „prsní pás“ zůstává platné. V kartě **Oblečení** lze oba kusy jednotlivě zapnout, obarvit nebo sundat. Slova nabízejí pojmenované odstíny a Detaily přesný výběr barvy. Příklady popisu jsou „Žena. Modré lněné spodky a bílý prsní ovin.“ a „Muž. Bez oblečení.“ Výčet kusů určuje celý oděv. Bez zmínky o oblečení se použije výchozí sada.

JSON uchovává seznam `outfit` s položkami `item` (`braies` nebo `bandeau`), `material` (`linen`) a `color` (hexadecimální barva). Starší soubory bez seznamu dostanou výchozí prádlo, prázdné pole zůstane prázdné. GLB zachová jednotlivé kusy, jejich barvy a vazbu na kostru. Vazba lnu, prošití a šňůrka v pase se vykreslují v editoru shaderem.

## Pohyb a kolize

V kartě Kostra lze nastavit pózu ručně. V ostatních kartách pohyb řídí příkazy, například „3 dřepy a pak mávni“. Paže se při kontaktu s trupem, stehny nebo druhým předloktím odtahují podle zjednodušeného modelu z kapslí. Poloha kostry se proto může mírně lišit od zadaného úhlu.

Vlasy používají vodicí body a trojúhelníky kůže v aktuální póze. Samostatné pružné prameny se od sebe odtlačují. Souvislý plášť rozpuštěných vlasů se řeší jako celek. Rychlá změna pózy nebo překrytí více částí těla může vést k průniku mezi kontrolními body.

## Ověření

Testy pokrývají zpětné čtení popisů, historii, mrkání, kontakt vlasů a paží a pohyb obou koster ve čtyřech sadách proporcí. V prohlížeči lze navíc ověřit materiály, doznění pohybu vlasů ve dřepu, přepínání detailu a otevření GLB v nezávislém prohlížeči.

Původ a licence modelů jsou v [public/models/LICENSE.txt](public/models/LICENSE.txt).


### Vizuální kontrola obličejů

Po sestavení projektu spustí `node tools/compare_faces.mjs` lokální Vite a Chrome bez okna. Cestu k prohlížeči lze nastavit proměnnou `CHROME`. Skript ověří posuvníky a uloží do `dist/faces` srovnávací obrázky pro oba modely zepředu, ze tří čtvrtin a z profilu. Varianta `age` ukazuje pleť bez vlasů, `hair` přidává účes, `clay` ukazuje samotný tvar při stárnutí a `character` porovnává charakter rysů. Volitelný první argument určuje jinou výstupní složku.
