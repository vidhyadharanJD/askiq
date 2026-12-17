# Adding the AskIQ chat bubble to an APEX app

Takes about 5 minutes. Do it once per APEX application.

1. **Accept the certificate once (self-signed for now).** Open `https://140.245.203.251:8089/` in the browser
   and choose *Advanced > Proceed*. Do this once per browser until we install a real certificate.
   Open TCP 8089 in the OCI security list of jd-app if the page does not load.

2. **Token package.** In the APEX workspace: *SQL Workshop > SQL Scripts*, upload `apex/askiq_apex.sql`.
   Replace `PASTE_SECRET_HERE` with the secret from the server
   (`grep ASKIQ_APEX_SECRET /u01/reactJS/askiq/askiq.env`) and run it.
   If it fails on DBMS_CRYPTO, ask ADMIN to run `GRANT EXECUTE ON sys.dbms_crypto TO <PARSING_SCHEMA>;`.

3. **Ajax Callback.** *Shared Components > Application Processes > Create*
   - Name `ASKIQ_TOKEN`, Process Point *Ajax Callback: Run this application process when requested by a page process*
   - PL/SQL Code: `htp.p(askiq_apex.token);`
   - Authorization: *Must Not Be Public User*

4. **Load the bubble on every page.** *Shared Components > User Interface Attributes > JavaScript > File URLs*:
   `https://140.245.203.251:8089/askiq.js`
   (Optional, to change the title: `https://140.245.203.251:8089/askiq.js?title=Ask%20Sales&subtitle=Sales%20and%20stock`)

5. Run the app, log in, click the orange-dot button at the bottom right.

Only logged-in users get a token, and each token is valid for 5 minutes. AskIQ logs every question with the
APEX user name in `ASKIQ.ASKIQ_LOG`.
