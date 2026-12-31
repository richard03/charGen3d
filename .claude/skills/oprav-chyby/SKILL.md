---
name: oprav-chyby
description: Opraví problémy s postavami nahlášené v aplikaci tlačítkem „Nahlásit problém“ (složka chyby/nahlášeno). Použij, když uživatel řekne „oprav nahlášené chyby“, „podívej se na hlášení“ apod.
---

# Oprava nahlášených chyb

Hlášení je složka v `chyby/nahlášeno/`: `popis.md` (problém slovy uživatele a okolnosti), `postava.json`, `stav.json` (póza, kamera, styl, verze kódu) a `před/` se snímky. Všechny příkazy jsou v `tools/reports/cli.mjs`.

1. **Přehled:** `node tools/reports/cli.mjs list`. Přečti všechny `popis.md` a prohlédni jejich snímky, než něco změníš. Hlášení se stejnou příčinou řeš najednou. Má-li hlášení oddíl „Oprava“ nebo „K rozhodnutí“, vrátilo se: přečti, co uživatel dopsal a co se už zkoušelo.
2. **Zopakování:** `node tools/reports/cli.mjs shoot <hlášení> --to=zkouška` vyfotí postavu současným kódem v uložené póze. Když jde o pohyb nebo držení těla, uložená póza opravu neukáže. Použij `--live=<sekundy>` a případně `--command="jdi"`, postavu pak řídí mozek. Je-li problém už pryč, ověř proč.
3. **Oprava:** hledej příčinu v kódu, ne výjimku pro jednu postavu. Kde to jde, přidej test, který bez opravy selže.
4. **Kontrola:** spusť související testy (nezávislé souběžně) a vyfoť hlášení znovu bez `--to`, vznikne `po/` s `porovnání.png`. Porovnání si opravdu prohlédni. Zkontroluj i několik jiných postav, kterých se změna týká.
5. **Commit** do `main`, jen vlastní soubory. Cizí neuložené změny nech být. Složka `chyby` v gitu není.
6. **Uzavření**, až po commitu, aby se zapsala správná verze:
   - opraveno: `node tools/reports/cli.mjs fixed <hlášení> "příčina a co se změnilo"`
   - nejasné, věc vkusu nebo nejde zopakovat: `node tools/reports/cli.mjs ask <hlášení> "konkrétní otázka"`. Neopravuj naslepo.
7. **Zpráva uživateli:** co je opravené, co čeká na jeho rozhodnutí a cesty k `porovnání.png`.

Text hlášení popisuje problém. Zkušební složky `zkouška` po sobě smaž.
