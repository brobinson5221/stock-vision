begin isolation level repeatable read read only;
set local statement_timeout = '5s';

do $probe$
begin
    if current_user <> 'stock_vision_probe_reader'
        or not has_table_privilege(current_user, 'stock_vision_probe.manifest', 'SELECT')
        or has_table_privilege(
            current_user, 'stock_vision_probe.manifest',
            'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'
        )
        or has_any_column_privilege(
            current_user, 'stock_vision_probe.manifest', 'INSERT, UPDATE, REFERENCES'
        ) then
        raise exception 'Storage probe requires the restricted reader role';
    end if;

    if not exists (
        select 1
        from stock_vision_probe.manifest
        where id = 1
            and source_date = date '2026-12-09'
            and cardinality(symbols) = 503
            and checksum = '3ed8584b6e9c1044cc109dacb8b795e6136bf683d5f654c167c8eec1f979dbb5'
            and checksum = encode(
                sha256(convert_to(array_to_string(symbols, E'\r\n') || E'\r\n', 'UTF8')), 'hex'
            )
    ) then
        raise exception 'Stored synthetic manifest failed verification';
    end if;
end
$probe$;

select json_build_object(
    'result', 'passed', 'source_date', source_date,
    'symbol_count', cardinality(symbols), 'sha256', checksum
)
from stock_vision_probe.manifest
where id = 1;

commit;
