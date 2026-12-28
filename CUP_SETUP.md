# NEXO COMMUNITY CUP #01 — prywatne zapisy

Moduł nie zmienia webhooków MatchZy, zapisywania wyników ani komend /ping, /live, /lastmatch i /history. Używa istniejącej bazy PostgreSQL i tworzy w niej dwie dodatkowe tabele dopiero przy korzystaniu z funkcji CUP.

Domyślnie moduł nie przyjmuje zgłoszeń. Nie wdrażaj bez przeprowadzenia próby na testowych kontach/kanałach.

## 1. Discord

1. Utwórz prywatną kategorię **CUP | TICKETY**: zwykłym użytkownikom odmów Wyświetlania kanału; bot i dedykowana rola obsługi CUP muszą mieć dostęp.
2. Utwórz lub wybierz rolę **CUP Obsługa** i przydziel ją tylko zaufanym osobom rozpatrującym zgłoszenia. Nie używaj roli @everyone. Nie jest potrzebne globalne uprawnienie Administrator dla bota lub moderatora.
3. Na istniejących kanałach **zapisy** i **lista-drużyn** daj zweryfikowanym użytkownikom wyświetlanie i historię wiadomości, lecz wyłącz wysyłanie wiadomości. W obu kanałach bot potrzebuje wyświetlania, wysyłania, czytania historii i osadzania linków; w kategorii ticketów dodatkowo potrzebuje zarządzania kanałami oraz uprawnieniami (Manage Roles). Upewnij się, że jego rola ma te uprawnienia również na poziomie serwera, jeśli Discord tego wymaga przy tworzeniu kanału.
4. Włącz tryb deweloperski Discorda i skopiuj ID kanału zapisów, ID kategorii ticketów, ID listy drużyn oraz ID roli obsługi. Nie trzeba kopiować tokena ani hasła do bazy.

Nowe kanały mają jawne indywidualne nadpisania uprawnień: odmawiają widoczności @everyone i przyznają ją wyłącznie zgłaszającemu, roli obsługi oraz botowi. Właściciel serwera i role z uprawnieniem Administrator mogą jednak ominąć ograniczenia kanałowe Discorda; nie dawaj tego uprawnienia przypadkowym użytkownikom. Nie synchronizuj ręcznie uprawnień utworzonych ticketów z kategorią.

## 2. Render

Dodaj zmienne środowiskowe do istniejącej usługi bota, zachowując wszystkie dotychczasowe zmienne:

| Zmienna | Wartość |
| --- | --- |
| CUP_ENABLED | true |
| CUP_SIGNUP_CHANNEL_ID | ID kanału zapisy |
| CUP_TICKET_CATEGORY_ID | ID prywatnej kategorii ticketów |
| CUP_LIST_CHANNEL_ID | ID kanału lista-drużyn |
| CUP_STAFF_ROLE_ID | ID roli CUP Obsługa |

Bot nadal używa dotychczasowych DISCORD_GUILD_ID, DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CHANNEL_ID i DATABASE_URL. Nie umieszczaj sekretów w GitHubie.

Po wdrożeniu bot sam rejestruje komendy serwerowe przy starcie. Jeśli potrzebna jest ręczna rejestracja, uruchom npm run deploy w bezpiecznym środowisku zawierającym zmienne Discorda.

## 3. Uruchomienie

1. /cup panel — publikuje zamknięty panel zapisów i listę drużyn (pierwsze uruchomienie).
2. /cup otworz — otwiera zapisy i aktywuje oba przyciski.
3. Wykonaj test z dwoma zwykłymi kontami (patrz niżej).
4. Dopiero po testach usuń lub zastąp stary publiczny formularz oraz starą ręczną listę drużyn. Bot aktualizuje swoje własne wiadomości, więc nie usuwa automatycznie wiadomości napisanych przez ludzi.
5. /cup zamknij — zamyka nowe zgłoszenia, ale istniejące tickety dalej działają.
6. /cup lista — odświeża publiczną listę po awarii/zmianie statusu.
7. /cup ticket — przywraca panel decyzji w konkretnym prywatnym tickecie.
8. /cup usun-ticket — usuwa kanał rozpatrzonego zgłoszenia, zachowując dane w bazie.

Komendy /cup są ograniczone do właściciela i dedykowanej roli obsługi. Właściciel i moderator nie mogą akceptować ani odrzucać swojego zgłoszenia; inny uprawniony członek obsługi musi to zrobić. Oczekujący wnioskodawca może wycofać swoje zgłoszenie; zaakceptowane zgłoszenie wycofuje niezależna obsługa.

## 4. Zasady przyjmowania zgłoszeń

- Formularze są modalne (nie są publikowane na ogólnym kanale).
- SteamID64 służy wykrywaniu duplikatów. Bot akceptuje 17-cyfrowe identyfikatory kont użytkowników i numeryczne linki do profili; nie rozwiązuje własnych adresów vanity /id/ i nie weryfikuje tożsamości właściciela konta Steam.
- Drużyna musi mieć 5 podstawowych zawodników oraz maksymalnie 2 rezerwowych. Kapitan jako pierwszy, każda linia w formacie SteamID64 | nick.
- Weryfikacja odbywa się w ticketach. Maksymalnie 4 zaakceptowane drużyny, niezależnie od liczby zgłoszeń oczekujących.
- Jeden aktywny wniosek na autora oraz na każdy SteamID64 we wszystkich aktywnych wnioskach. Aby dołączyć wcześniej zapisanego gracza indywidualnego do drużyny, obsługa wycofuje jego zgłoszenie indywidualne przed zgłoszeniem całego składu. Zaakceptowany gracz indywidualny czeka na przydział i nie zajmuje automatycznie miejsca w drużynie.
- Publiczne są tylko nazwy zaakceptowanych drużyn, nicki zaakceptowanych członków ich składów i liczba oczekujących graczy indywidualnych. Dane SteamID64, FACEIT, informacje o rekrutacji i decyzje negatywne pozostają w ticketach i bazie.
- Rola obsługi jest oznaczana w nowych ticketach. Powiadomienie ping zależy od możliwości oznaczania tej roli i ustawień Discorda; nowy kanał powstaje niezależnie od tego.
- Nie zbieraj haseł, tokenów ani zbędnych danych osobowych. Po turnieju ustal termin usunięcia formularzy z bazy i usuń zakończone tickety. Usunięcie kanału nie usuwa rekordu z PostgreSQL; obecna wersja nie ma automatycznego mechanizmu retencji.
- Uruchamiaj jedną aktywną instancję tego samego bota. Nie testuj na równoległej instancji z tym samym tokenem, jeżeli produkcyjny bot nadal obsługuje interakcje.

## 5. Test przed oficjalnymi zapisami

- Uruchom npm test (testy jednostkowe niezależne od tokenów i bazy). Opcjonalny test SQL uruchomisz po lokalnej instalacji npm install --no-save --no-package-lock @electric-sql/pglite; nie łączy się z bazą Rendera.
- Konto A klika „Zgłoś się indywidualnie”, podaje dane testowe i otrzymuje prywatną odpowiedź.
- Konto B, bez uprawnień obsługi i Administrator, nie widzi kanału A.
- Konto A nie może zaakceptować własnego ani cudzego wniosku. Obsługa rozpatruje zgłoszenie; nie ma publicznej informacji o odrzuceniu.
- Ponowna próba aktywnego zgłoszenia tego samego autora lub SteamID64 jest blokowana. Sprawdź również 5., 6. i 7. członka składu, próbę wpisania ośmiu oraz próbę zaakceptowania piątej drużyny.
- Sprawdź prywatność po restarcie i trwałość statusów. Sprawdź /cup lista.
- Wycofaj testowe zgłoszenia i usuń ich tickety; nie pozostawiaj testowych ekip na liście.
- Sprawdź /ping, /live, /lastmatch, /history i testowy webhook MatchZy.
- Dopiero wtedy otwórz zapisy dla uczestników.

## Wycofanie zmiany

Zamknij zapisy komendą /cup zamknij. Jeśli potrzebujesz awaryjnie wyłączyć całe API CUP, ustaw CUP_ENABLED=false i uruchom ponownie usługę. Nie usunie to zgłoszeń ani istniejących kanałów. W razie konieczności przywróć poprzedni commit Rendera; tabele meczów pozostaną niezmienione.
