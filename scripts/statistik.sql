SELECT item AS "Vad",
       SUM(CASE WHEN day > to_char((now() AT TIME ZONE 'Europe/Stockholm') - interval '7 days', 'YYYY-MM-DD') THEN total ELSE 0 END) AS "7 dagar",
       SUM(CASE WHEN day > to_char((now() AT TIME ZONE 'Europe/Stockholm') - interval '30 days', 'YYYY-MM-DD') THEN total ELSE 0 END) AS "30 dagar",
       SUM(CASE WHEN day > to_char((now() AT TIME ZONE 'Europe/Stockholm') - interval '365 days', 'YYYY-MM-DD') THEN total ELSE 0 END) AS "365 dagar"
  FROM visit_counts
 GROUP BY item
 ORDER BY 3 DESC, 1
