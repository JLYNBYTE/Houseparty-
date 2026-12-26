PRIVATE LOUNGE – SUPABASE-VERBINDUNG (ERSTER APP-PROTOTYP)

Enthalten:
- Mobile Login-Oberfläche
- Supabase-E-Mail/Passwort-Anmeldung
- Profilabruf aus public.profiles
- Anzeige von approved / pending / blocked
- PWA-Manifest und einfacher Service Worker

VOR DEM START:
1. Öffne config.js.
2. Ersetze HIER_DEIN_sb_publishable_KEY_EINFUEGEN durch den kopierten sb_publishable_...-Schlüssel.
3. Niemals einen Secret- oder service_role-Key eintragen.

WICHTIG:
- Die Projekt-URL ist bereits eingetragen.
- Der Prototyp enthält absichtlich keine öffentliche Registrierung.
- Die Anwendung muss über HTTPS oder localhost bereitgestellt werden; ES-Module funktionieren nicht zuverlässig beim direkten Öffnen als file://.
- Vor öffentlichem Einsatz müssen weitere Datenbank-Sicherheitsregeln und ein vollständiger Test der Freigabe-/Mitgliederlimit-Logik erfolgen.
- Das bestehende Datenbankschema wird nicht automatisch geändert.
