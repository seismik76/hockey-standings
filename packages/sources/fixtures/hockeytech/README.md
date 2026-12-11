# HockeyTech fixtures

The Alberta Elite Hockey League U13 AA's statview feed (`lscluster.hockeytech.com/feed/index.php?feed=statviewfeed`, client `hockeyalberta`, league 18), captured 2026-12-08, as served: JSONP, `({...})`.

- `seasons-18.jsonp`: `view=seasonsForLeague&league=18`, whole. Season 273 is "AEHL U13AA 2026-27 Regular Season", 188 the 2025-26 one.
- `standings-273.jsonp`: `view=teams&groupTeamsBy=division&context=overall&season=273`, trimmed to the Calgary and South divisions.
- `standings-188.jsonp`: the same for 2025-26 (finished), trimmed to the Calgary division. Its leader carries a clinch mark, "y - Springbank Rockies".
- `schedule-273.jsonp`: `view=schedule&team=-1&season=273&month=-1&location=homeaway`, trimmed to every game of the Calgary division's 11 teams (165, 72 of them final) and the first 4 games of other divisions.

Team names, scores, dates and arenas only; the feed has no people in these views.
