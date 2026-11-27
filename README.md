# Mapa MD Fellows

Interaktywna mapa: gdzie są MD Fellows. Po kliknięciu w miasto widać imiona i nazwiska, batch i krótki opis. Kliknięcie w imię otwiera LinkedIna. Można filtrować po batchu (MD1–MD5) i szukać po nazwisku.

## Pliki

| Plik | Co to |
|---|---|
| `index.html` | strona i wygląd |
| `app.js` | logika mapy; **na górze link do arkusza** (`SHEET_CSV_URL`) |
| `cities.js` | współrzędne miast; nowe miasto dopisujesz tutaj |
| `fallback-data.js` | kopia danych z 27.11.2026, używana gdy arkusz nie odpowiada |
| `dane-do-arkusza.csv` | gotowe dane do wklejenia do Google Sheets |

## 1. Arkusz z danymi (dane na żywo)

Mapa czyta arkusz Google opublikowany jako CSV. Kolumny (kolejność dowolna, ważne nagłówki):

`imię i nazwisko` · `batch` (np. `mentee-md5`) · `miasto` · `kategoria` · `opis` · `linkedin_url`

- **`linkedin_url` musi zawierać zwykły adres** (`https://www.linkedin.com/in/...`), a nie podlinkowany tekst ani „chip”. Przy publikacji jako CSV Google przekazuje tylko widoczny tekst komórki, więc bez zwykłego adresu linki do LinkedIna nie zadziałają.
- Dwa miasta oddzielasz ukośnikiem: `Warszawa / San Francisco`. Osoba pojawi się w obu miejscach z dopiskiem.
- Kraj po przecinku jest ignorowany: `Leuven, Belgia` → Leuven.

Najprościej: zaimportuj `dane-do-arkusza.csv` do nowego arkusza (Plik → Importuj) albo wklej ją jako nową zakładkę.

**Publikacja:** Plik → Udostępnij → Opublikuj w internecie → wybierz zakładkę → format **CSV** → Opublikuj. Skopiuj link i wklej go w `app.js`:

```js
const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/.../pub?gid=0&single=true&output=csv";
```

Uwaga: Google odświeża opublikowany CSV z kilkuminutowym opóźnieniem.

## 2. Wrzucenie na Vercel

**Przez GitHub (polecane, każda zmiana publikuje się sama):**
1. Załóż repo na GitHubie i wrzuć do niego wszystkie pliki z tego folderu (przez stronę: „Add file → Upload files”).
2. Na vercel.com: **Add New → Project** → wybierz repo → Framework Preset: **Other** → **Deploy**.
3. Dostajesz adres `nazwa.vercel.app`. Własną domenę dodasz w Settings → Domains.

**Bez GitHuba:** w terminalu w tym folderze uruchom `npx vercel`, a potem `npx vercel --prod`.

## Nowe miasto

Jeśli ktoś mieszka w mieście, którego nie ma w `cities.js`, nie pojawi się na mapie (zostanie na liście z dopiskiem „brak lokalizacji”). Dopisz miasto w `cities.js`:

```js
"poznan": [52.4064, 16.9252, "Poznań"],
```

Klucz piszesz małymi literami, bez polskich znaków. Współrzędne znajdziesz w Google Maps: prawy klik w miejsce na mapie.
