# Prostředí a editor 3D scén

**Stav dokumentu** — Koncepční návrh. Technické řešení a pořadí etap upřesníme podle současné architektury aplikace.

## Cíl

Uživatel si vytvoří postavy, oblékne je, umístí je do prostředí a nastaví jejich pózy, osvětlení a kameru. Výslednou scénu si může uložit pro další úpravy. Dlouhodobým cílem je virtuální studio pro tvorbu obrázků a animací.

Prostředí bude fungovat jako upravitelná šablona. Například na louku bude možné přidat chatu, vybavit ji nábytkem, před ni umístit lavičku s ohništěm a kolem něj posadit několik postav. Jednotlivé objekty půjde přesouvat, nahrazovat a odstraňovat.

## 1. Šablony prostředí

| Prostředí | Obsah |
|---|---|
| Louka | Travnatý terén, stromy v dálce, tráva, květiny, obloha |
| Místnost | Podlaha, stěny, strop, okna, dveře |
| Břeh řeky | Nerovný terén, animovaná voda, písek, vegetace |
| Městská ulice | Silnice, chodníky, fasády domů, lampy |
| Les | Stromy, lesní půda, kapradiny, rozptýlené světlo |
| Pláž | Písek, moře, vlny, skály |
| Poušť | Písečné duny, kameny, ostré slunce |
| Studio | Neutrální pozadí, podlaha, studiové osvětlení |
| Prázdná scéna | Současná souřadnicová síť |

## 2. Vytváření prostředí

### Procedurální generování

Program vytvoří geometrii podle parametrů a pravidel. U louky nejprve vytvoří plochu, pomocí šumové funkce vymodeluje terén a nanese textury trávy a zeminy. Poté rozmístí trsy trávy, květiny, kameny a stromy. Nakonec doplní oblohu a slunce.

Příklad nastavení louky v editoru

| Parametr | Ukázková hodnota |
|---|---:|
| Velikost terénu | 100 m |
| Členitost terénu | 20 % |
| Výška trávy | 15 cm |
| Hustota trávy | 70 % |
| Množství květin | 30 % |
| Množství stromů | 50 % |
| Množství kamenů | 20 % |
| Seed | 18472 |

Tlačítko **Generovat** vytvoří krajinu podle zadaných hodnot. Seed určuje počáteční stav generátoru náhodných čísel. Při stejných parametrech, seedu a verzi generátoru lze zopakovat stejné rozmístění prvků. Podobný postup lze využít pro místnosti, ulice i vesnice.

### Samostatné 3D modely

Složitější objekty, jako jsou nábytek, stromy, budovy, vozidla nebo dekorace, bude aplikace načítat z knihovny ve formátu GLB/glTF. Modely lze vytvořit v Blenderu, získat z knihoven s vhodnou licencí nebo vytvořit pomocí AI nástrojů. Jeden model se může objevit vícekrát v různých scénách.

### HDRI pozadí a osvětlení

Panoramatický obraz s vysokým dynamickým rozsahem může tvořit vzdálené pozadí a zároveň sloužit jako zdroj osvětlení a odrazů. Například horské panorama v dálce může zajistit HDRI. Terén v dosahu postavy a předměty, se kterými bude pracovat, budou mít vlastní 3D geometrii.

## 3. Knihovna objektů

Každá položka bude mít obrázkový náhled. Uživatel přetáhne vybraný objekt myší do scény.

| Kategorie | Příklady položek |
|---|---|
| Nábytek | Židle, stoly, postele, pohovky, skříně, police |
| Příroda | Stromy, keře, kameny, květiny, tráva |
| Architektura | Stěny, podlahy, dveře, okna, schody, ploty |
| Předměty | Bedny, sudy, lahve, knihy, nástroje |
| Město | Lampy, lavičky, značky, vozidla |
| Světla | Zdroje světla pro nasvícení scény |
| Vlastní modely | Modely importované uživatelem |

## 4. Umístění a úpravy objektů

Po výběru předmětu se ve 3D pohledu zobrazí ovládací prvky pro posun, rotaci a změnu velikosti. Uživatel může upravovat každou osu zvlášť nebo měnit velikost rovnoměrně. Další akce zahrnují duplikování, odstranění, seskupování, zarovnání podle mřížky a zamknutí proti nechtěnému posunu.

Při přetažení objektu vyšle aplikace z kamery paprsek přes pozici kurzoru do scény. Z průsečíku s povrchem určí místo položení předmětu. Tento postup se nazývá **raycasting**. Umožní umístit kámen na svah, hrnek na stůl nebo knihu do police.

Příklad panelu vlastností dřevěné židle

| Vlastnost | Ukázkové nastavení |
|---|---|
| Pozice X, Y, Z | 1,20 m / 0,00 m / −0,75 m |
| Rotace X, Y, Z | 0° / 45° / 0° |
| Měřítko X, Y, Z | 1,00 / 1,00 / 1,00 |
| Materiál a barva | Světlý dub, #A47852 |
| Vrhat a přijímat stíny | Obojí zapnuto |
| Kolize | Zapnuté |
| Fyzikální simulace | Vypnutá |
| Zamknutí | Vypnuté |

## 5. Materiály a textury

Knihovna materiálů umožní měnit vzhled objektů bez výměny modelu. V místnosti tak půjde vyměnit parkety za dlažbu, bílou omítku za cihly nebo dřevo dveří za kov.

Pro věrohodnou reakci povrchů na světlo použijeme fyzikálně založené vykreslování (PBR).

| Textura | Účel |
|---|---|
| Base Color | Základní barva a kresba povrchu |
| Normal Map | Vzhled drobných nerovností při osvětlení |
| Roughness | Drsnost povrchu a ostrost odrazů |
| Metallic | Kovový charakter materiálu |
| Ambient Occlusion | Zastínění v záhybech a prohlubních |
| Height Map | Výškový profil povrchu |

## 6. Osvětlení a atmosféra

Panel prostředí umožní měnit denní dobu, směr a intenzitu slunce, oblačnost, mlhu, sílu větru, počasí a roční období. Samostatné přepínače budou ovládat dynamické stíny, pohyb vegetace a odrazy.

Stejnou louku tak půjde zobrazit za slunečného poledne, mlžného podzimního rána, při západu slunce nebo za měsíční noci. Pozdější rozšíření zahrnují pohyb trávy a listů ve větru, déšť, sněžení, tekoucí vodu a padající listí.

## 7. Interakce postav s předměty

Objekty mohou kromě modelu obsahovat seznam podporovaných akcí a pomocné body pro umístění postavy a jejích končetin.

| Předmět | Možné interakce |
|---|---|
| Židle | Sednout si, vstát |
| Postel | Lehnout si, sednout si na okraj |
| Lavička | Posadit jednu nebo více postav |
| Stůl | Opřít se, položit ruce na desku |
| Zeď | Opřít se zády nebo rukou |
| Bedna | Sednout si, zvednout, přenést |
| Hrnek | Uchopit, napít se |
| Dveře | Otevřít, zavřít |
| Schody | Vystoupat, sestoupit |

Například židle bude mít interakční body pro pánev, oporu zad a polohu chodidel. Po výběru postavy a akce **Sednout na židli** aplikace umístí pánev na sedák a nastaví základní pózu. Inverzní kinematika (IK) pomůže přizpůsobit polohu končetin výšce sedáku, okolnímu povrchu a proporcím konkrétní postavy.

## 8. Fyzika a kolize

Pro fyzikální simulaci lze zvážit engine Rapier. Objekty se budou lišit způsobem pohybu.

| Typ | Chování a příklady |
|---|---|
| Statický | Zůstává na místě. Patří sem terén, budovy, stěny a velké kameny. |
| Dynamický | Reaguje na gravitaci a síly. Příkladem jsou míče, bedny a lahve. |
| Kinematický | Pohyb řídí aplikace nebo animace. Patří sem dveře, pohybující se postavy a výtahy. |

Při ručním aranžování půjde simulaci vypnout. Funkce **Nechat dopadnout** ji krátce spustí pro vybrané objekty. Po ustálení bude možné jejich polohy zafixovat. Tak lze například přirozeně rozmístit hromadu kamení nebo nechat popadat bedny.

## 9. Rozhraní editoru

Režim **Scéna** bude dostupný vedle úprav postavy, oblečení, pózy a kamery.

| Část rozhraní | Obsah |
|---|---|
| Levý panel | Šablony prostředí a knihovna objektů s náhledy |
| Střed | 3D pohled s výběrem a manipulací s objekty |
| Pravý panel | Vlastnosti výběru, transformace, materiál, fyzika a interakce |
| Spodní lišta | Posun, rotace, velikost, přichycení, mřížka a krok zpět |

Strom scény usnadní výběr a správu objektů i v případě, že jsou ve 3D pohledu zakryté.

~~~
Scéna 01
├── Prostředí – Louka
│   ├── Terén
│   ├── Obloha
│   └── Slunce
├── Postavy
│   ├── Postava 01
│   └── Postava 02
├── Objekty
│   ├── Dub 01
│   ├── Dub 02
│   ├── Lavička
│   ├── Kámen 01
│   └── Kámen 02
└── Kamery
    ├── Kamera 01
    └── Kamera 02
~~~

## 10. Ukládání a export

Soubor scény ve formátu JSON bude obsahovat

- šablonu prostředí, její parametry a seed,
- postavy včetně jejich nastavení a póz,
- seznam objektů, jejich transformace a seskupení,
- použité materiály,
- nastavení světel a atmosféry,
- nastavení kamer,
- vazby mezi postavami a předměty.

Modely a textury zůstanou v knihovně. Soubor scény na ně bude odkazovat, takže při přenosu scény bude potřeba zajistit i dostupnost odkazovaných souborů. Později lze doplnit export do GLB pro další zpracování například v Blenderu v rozsahu podporovaném formátem a exportérem.

## 11. Výkon v prohlížeči

| Technika | Přínos |
|---|---|
| Instancing | Vykreslí mnoho kopií stejného modelu, například trsů trávy, v malém počtu vykreslovacích volání. |
| Úrovně detailu (LOD) | Pro vzdálené objekty použije jednodušší modely. |
| Frustum culling | Vynechá objekty mimo záběr kamery. |
| Komprese textur | Sníží spotřebu grafické paměti při použití formátů podporovaných GPU. |
| Načítání podle potřeby | Odloží načítání modelů do okamžiku použití. |
| Sdílení geometrie | Umožní více objektům využívat stejná geometrická data v paměti. |

Kvalitu vykreslování prostředí bude možné nastavit nezávisle na kvalitě postav.

## 12. Navržené etapy vývoje

| Etapa | Obsah | Odhad náročnosti |
|---|---|---|
| 1 | Základní systém prostředí, podlaha, obloha, světla a stíny | Nižší |
| 2 | Studio, louka a místnost | Nižší až střední |
| 3 | Knihovna objektů, vkládání a manipulace | Střední |
| 4 | Ukládání a načítání kompletních scén | Střední |
| 5 | Materiály, textury a import vlastních GLB modelů | Střední |
| 6 | Řeka, les, městská ulice a další prostředí | Vyšší |
| 7 | Počasí, vítr, voda a atmosférické efekty | Vyšší |
| 8 | Kolize a fyzika | Vyšší |
| 9 | Interakce postav s předměty a inverzní kinematika | Vysoká |
