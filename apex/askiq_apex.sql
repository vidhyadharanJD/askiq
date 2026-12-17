-- =====================================================================================================
-- AskIQ chat bubble for an Oracle APEX application - token package.
-- Run in SQL Workshop > SQL Scripts (or SQL*Plus), connected as the APP'S PARSING SCHEMA.
--
-- Before running: replace PASTE_SECRET_HERE with the value of ASKIQ_APEX_SECRET. On the AskIQ server:
--     grep ASKIQ_APEX_SECRET /u01/reactJS/askiq/askiq.env
-- Needs EXECUTE on DBMS_CRYPTO for the parsing schema (run once as ADMIN / DBA):
--     GRANT EXECUTE ON sys.dbms_crypto TO <PARSING_SCHEMA>;
--
-- Then in the APEX app (see docs/APEX_SETUP.md):
--   1. Shared Components > Application Processes > Create
--        Name: ASKIQ_TOKEN   Process Point: Ajax Callback   Code:  htp.p(askiq_apex.token);
--        Authorization Scheme: Must Not Be Public User
--   2. Shared Components > User Interface Attributes > JavaScript > File URLs:
--        https://<askiq-server>:8089/askiq.js
-- =====================================================================================================

create or replace package askiq_apex authid definer as
  -- Short-lived signed token for the logged-in APEX user: aq1.<hex user>.<app id>.<expiry>.<hmac>
  function token return varchar2;
end askiq_apex;
/

create or replace package body askiq_apex as
  c_secret constant varchar2(200) := 'PASTE_SECRET_HERE';
  c_ttl    constant number := 300;                      -- seconds; the bubble asks for a new token per question

  function token return varchar2 is
    l_user varchar2(255) := v('APP_USER');
    l_now  number := round((cast(sys_extract_utc(systimestamp) as date) - date '1970-01-01') * 86400);
    l_body varchar2(1000);
  begin
    if c_secret = 'PASTE_SECRET_HERE' then
      raise_application_error(-20001, 'AskIQ: put the ASKIQ_APEX_SECRET value into package askiq_apex');
    end if;
    if l_user is null or upper(l_user) in ('NOBODY', 'APEX_PUBLIC_USER') then
      raise_application_error(-20002, 'AskIQ: user is not logged in');
    end if;
    l_body := 'aq1.' || rawtohex(utl_raw.cast_to_raw(l_user)) || '.' || v('APP_ID') || '.' || to_char(l_now + c_ttl);
    return l_body || '.' || lower(rawtohex(dbms_crypto.mac(utl_raw.cast_to_raw(l_body), dbms_crypto.hmac_sh256, utl_raw.cast_to_raw(c_secret))));
  end token;
end askiq_apex;
/

-- Quick check (should print a long value starting with aq1. - only works inside an APEX session for the user part):
-- select askiq_apex.token from dual;
