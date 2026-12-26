# Recepten

Lievens recepten als installeerbare webapp (PWA), verhuisd van zijn Wix-site
(lieven81.wixsite.com/liven) naar GitHub Pages.

- Live: https://liven81.github.io/recepten/
- Data: `recepten.json` (één recept per object, foto's in `fotos/`)
- Zoeken op titel en ingrediënt, filteren op categorie/niveau, favorieten,
  delen, afdrukken, scherm aan houden tijdens het koken.
- Per recept "gemaakt op"-datums (meerdere, met "Vandaag gemaakt"-knop;
  kaart toont "Laatst gemaakt", sorteeroptie "Laatst gemaakt") en
  opmerkingen. De oude opmerkingen van Wix zijn teruggehaald (34 bij
  25 recepten, veld `opmerkingen` in `recepten.json`, label "Wix");
  vier daarvan waren een datum waarop het recept gemaakt was en zijn
  in v1.2 omgezet naar "gemaakt op"-datums (veld `gemaakt_op` in
  `recepten.json`, bij het laden één keer overgenomen in de eigen
  datums op het toestel, daarna gewoon verwijderbaar).
  Eigen datums en opmerkingen staan in localStorage op het toestel,
  met back-up export/import in de footer.
- Cloudsync (v1.3): datums, eigen opmerkingen en favorieten syncen
  automatisch over alle toestellen via het gedeelde Supabase-project
  "Vocabulaire" (zelfde login als HoReCaLog; één keer inloggen per
  toestel, sessie blijft bewaard). Tabellen `recepten_datums`,
  `recepten_opmerkingen` en `recepten_favorieten` met RLS die alleen
  Lieven en Romina toelaat; aanmaken met `supabase-recepten.sql`
  (eenmalig in de SQL Editor). Zonder login of zonder tabellen werkt
  de app volledig lokaal, met statusmelding in de footer.
  Sync-keuzes: wijzigingen gaan via een wachtrij in localStorage
  (offline wijzigingen en verwijderingen propageren alsnog zodra er
  verbinding is); bij de eerste sync op een toestel wordt lokaal en
  cloud samengevoegd (union, geen dubbels, niets gaat verloren),
  daarna is de cloud de bron van waarheid. Ophalen gebeurt bij
  inloggen/laden, bij terugkeer naar de app en elke minuut.
  Wix-opmerkingen in `recepten.json` syncen niet.
- Ingrediënten worden niet afgevinkt (bewust verwijderd in v1.1) en
  voedingscijfers (calorieën e.d.) zijn uit de recepten gehaald.
- Nieuw recept toevoegen: object aan `recepten.json` toevoegen + foto in `fotos/`,
  versie in `versie.json` en `APP_VERSIE` in `app.js` verhogen.

v1.3 — 26 december 2026 (v1.0/v1.1/v1.2 dezelfde dag en de avond ervoor).
Alleen recepten; kerntemperaturen, notities en Lego
zijn bewust (nog) niet mee verhuisd.
