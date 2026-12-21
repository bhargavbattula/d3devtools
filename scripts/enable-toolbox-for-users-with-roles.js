/*
 * Enable the d3tools Toolbox (bbr_showtoolbox = true) for every user who has at least one security role.
 *
 * HOW TO RUN
 *   1. Open the Dynamics 365 environment in the browser (any page of a model-driven app), signed in
 *      as a user who can update User (systemuser) records, e.g. System Administrator.
 *   2. Press F12 -> Console, paste this whole file, press Enter.
 *   3. First run is a DRY RUN: it only lists the users it would update.
 *      To really update, set DRY_RUN = false below and run it again.
 *   4. Users see the pane after their next page reload.
 *
 * To hide the Toolbox again for one user:
 *   Xrm.WebApi.updateRecord("systemuser", "<systemuserid>", { bbr_showtoolbox: false });
 *
 * Runs against the environment of the current browser tab only. Uses the signed-in session;
 * no tokens or passwords needed.
 */
(async () => {
    // ---------------- settings ----------------
    const DRY_RUN = true;                 // true = only list users; false = update them
    const ONLY_ENABLED_USERS = true;      // skip disabled users
    const SKIP_APPLICATION_USERS = true;  // skip app/service principal users
    const INCLUDE_TEAM_ROLES = false;     // also count roles a user gets only through a team
    const PARALLEL_UPDATES = 5;           // how many PATCH calls at once
    const FLAG = "bbr_showtoolbox";
    // ------------------------------------------

    const clientUrl = (window.Xrm && Xrm.Utility && Xrm.Utility.getGlobalContext)
        ? Xrm.Utility.getGlobalContext().getClientUrl()
        : window.location.origin;
    const api = `${clientUrl}/api/data/v9.2`;
    const odata = { "Accept": "application/json", "OData-MaxVersion": "4.0", "OData-Version": "4.0" };
    // Paging applies to reading the user list only; updates get plain headers.
    const queryHeaders = { ...odata, "Prefer": "odata.maxpagesize=500" };
    const updateHeaders = { ...odata, "Content-Type": "application/json", "If-Match": "*" };   // update only, never create

    // Users with at least one directly assigned role (optionally: or a role via one of their teams)
    const roleFilter = INCLUDE_TEAM_ROLES
        ? "(systemuserroles_association/any(r:r/roleid ne null) or teammembership_association/any(t:t/teamroles_association/any(tr:tr/roleid ne null)))"
        : "systemuserroles_association/any(r:r/roleid ne null)";

    const filters = [roleFilter, `(${FLAG} eq false or ${FLAG} eq null)`];
    if (ONLY_ENABLED_USERS) filters.push("isdisabled eq false");
    if (SKIP_APPLICATION_USERS) filters.push("applicationid eq null");

    let url = `${api}/systemusers?$select=systemuserid,fullname,domainname,${FLAG}` +
        `&$filter=${encodeURIComponent(filters.join(" and "))}&$orderby=fullname`;

    // ---- 1. Retrieve (all pages) ----
    const users = [];
    while (url) {
        const res = await fetch(url, { headers: queryHeaders, credentials: "same-origin" });
        if (!res.ok) {
            console.error("Toolbox: query failed", res.status, await res.text());
            return;
        }
        const data = await res.json();
        users.push(...data.value);
        url = data["@odata.nextLink"] || null;
    }

    console.log(`Toolbox: ${users.length} user(s) with a security role and ${FLAG} not yet true.`);
    console.table(users.map(u => ({ name: u.fullname, login: u.domainname, current: u[FLAG] })));

    if (DRY_RUN) {
        console.log("Toolbox: DRY RUN - nothing updated. Set DRY_RUN = false and run again to update these users.");
        return;
    }
    if (!users.length) {
        console.log("Toolbox: nothing to update.");
        return;
    }
    const asked = Date.now();
    if (!confirm(`Set ${FLAG} = Yes for ${users.length} user(s) in ${clientUrl}?`)) {
        // A confirm the browser suppressed returns false at once, without showing anything.
        console.warn(Date.now() - asked < 100
            ? "Toolbox: the confirm box was blocked by the browser, so nothing was updated. Reload the page and run the script again."
            : "Toolbox: cancelled, nothing updated.");
        return;
    }
    console.log(`Toolbox: updating ${users.length} user(s)...`);

    // ---- 2. Update ----
    const ok = [], failed = [];
    const queue = users.slice();
    async function worker() {
        while (queue.length) {
            const u = queue.shift();
            try {
                const res = await fetch(`${api}/systemusers(${u.systemuserid})`, {
                    method: "PATCH",
                    headers: updateHeaders,
                    credentials: "same-origin",
                    body: JSON.stringify({ [FLAG]: true })
                });
                if (res.ok) ok.push(u);
                else failed.push({ name: u.fullname, login: u.domainname, status: res.status, error: (await res.text()).slice(0, 300) });
            } catch (e) {
                failed.push({ name: u.fullname, login: u.domainname, status: "network", error: String(e) });
            }
            if ((ok.length + failed.length) % 25 === 0) {
                console.log(`Toolbox: ${ok.length + failed.length}/${users.length} processed...`);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_UPDATES, users.length) }, worker));

    console.log(`Toolbox: done. Updated ${ok.length}, failed ${failed.length}.`);
    if (failed.length) {
        console.error("Toolbox: these users were not updated:");
        console.table(failed);
    } else {
        console.log("Toolbox: users see the pane after they reload the page.");
    }
})();
