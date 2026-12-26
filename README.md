# Recepten

Lievens recepten als installeerbare webapp (PWA), verhuisd van zijn Wix-site
(lieven81.wixsite.com/liven) naar GitHub Pages.

- Live: https://liven81.github.io/recepten/
- Data: `recepten.json` (één recept per object, foto's in `fotos/`)
- Zoeken op titel en ingrediënt, filteren op categorie/niveau, favorieten,
  delen, afdrukken, scherm aan houden tijdens het koken.
- Per recept "gemaakt op"-datums (meerdere, met "Vandaag gemaakt"-knop;
  kaart toont "Laatst gemaakt", sorteeroptie "Laatst gemaakt") en
  opmerkingen. De oude opmerkingen van Wix zijn teruggehaald (35 bij
  25 recepten, veld `opmerkingen` in `recepten.json`, label "Wix");
  eigen datums en opmerkingen staan in localStorage op het toestel,
  met back-up export/import in de footer.
- Ingrediënten worden niet afgevinkt (bewust verwijderd in v1.1) en
  voedingscijfers (calorieën e.d.) zijn uit de recepten gehaald.
- Nieuw recept toevoegen: object aan `recepten.json` toevoegen + foto in `fotos/`,
  versie in `versie.json` en `APP_VERSIE` in `app.js` verhogen.

v1.1 — 26 december 2026. Alleen recepten; kerntemperaturen, notities en Lego
zijn bewust (nog) niet mee verhuisd.
