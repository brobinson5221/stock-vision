-- Removes what phone alerts left behind after they were taken out of the app: the saved levels,
-- settings, filter alerts and alert history go for good. Nothing else used these objects.
-- Apply only with the owner's approval, outside market hours, by itself: not with `db push`, which
-- would also apply the skipped monthly recap file. One transaction; no cascade, so anything
-- unexpected that depends on these stops the whole file.
begin;

drop view public.private_alert_log, public.private_price_alerts, public.private_alert_settings,
    public.private_filter_alerts;

grant stock_vision_publish_owner to current_user;
set local role stock_vision_publish_owner;
drop function private_prices.due_price_alerts();
drop function private_prices.mark_price_alerts(jsonb);
drop function private_prices.due_filter_alerts();
drop function private_prices.mark_filter_alerts(jsonb);
drop function private_prices.judge_filters();
drop function private_prices.usual_moves(date);
drop function private_prices.day_moves(timestamptz);
drop function private_prices.alert_split_factor(text, date, date);
drop function private_prices.alert_room(timestamptz, date);
reset role;
revoke stock_vision_publish_owner from current_user;

-- Their triggers, policies and grants go with them.
drop table private_prices.filter_match, private_prices.filter_alert, private_prices.filter_alert_log,
    private_prices.price_alert, private_prices.alert_log, private_prices.sector_alert_sent,
    private_prices.alert_settings;

drop function private_prices.rearm_price_alert();
drop function private_prices.log_price_alert();
drop function private_prices.reseed_filter_alert();
commit;
