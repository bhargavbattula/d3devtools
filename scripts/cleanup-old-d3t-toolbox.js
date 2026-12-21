/*
 * Clean up what Toolbox 1.0.0.3 and earlier left in an environment.
 *
 * Those versions used a "d3tools" publisher and the d3t_ prefix. An unmanaged
 * import of them leaves its web resources (d3t_/toolbox/*) and its hidden
 * command bar button behind after the solution is deleted. The button keeps
 * loading d3t_/toolbox/loader.js, which asks for the old d3t_showtoolbox
 * column on every form and view. 1.0.0.4 and later use bbr_ and are not
 * touched by this script.
 *
 * What it does:
 *   - If the old solution is still installed, it stops and says so: delete
 *     that solution in Solutions instead, it removes its own components.
 *   - Otherwise it deletes the unmanaged leftovers: the d3t_/toolbox/* web
 *     resources, the d3t_showtoolbox column on the User table and the old
 *     "d3tools" publisher.
 *   - Dataverse won't delete a web resource something still points at. If
 *     the old command bar button still references d3t_/toolbox/loader.js,
 *     that delete fails; the script then lists what references it and
 *     replaces the loader with one that does nothing, so the old column is
 *     no longer requested.
 *
 * HOW TO RUN
 *   1. Open the environment in the browser (any page of a model-driven app),
 *      signed in as a System Administrator or System Customizer.
 *   2. Press F12 -> Console, paste this whole file, press Enter.
 *   3. The first run is a DRY RUN: it only lists what it would change.
 *      To really change it, set DRY_RUN = false below and run it again.
 *   4. Reload the app (Ctrl+F5).
 *
 * Runs against the environment of the current browser tab only. Uses the
 * signed-in session; no tokens or passwords needed.
 */
(async () => {
    // ---------------- settings ----------------
    const DRY_RUN = true;              // true = only list; false = change
    const DELETE_OLD_COLUMN = true;    // delete the old d3t_showtoolbox column
    const DELETE_OLD_PUBLISHER = true; // delete the old "d3tools" publisher once nothing uses it
    // ------------------------------------------
    const OLD_PREFIX = "d3t_/toolbox/";
    const OLD_LOADER = "d3t_/toolbox/loader.js";
    const OLD_COLUMN = "d3t_showtoolbox";
    const OLD_PUBLISHER = "d3tools";
    const COMPONENT = { 1: "table", 2: "column", 26: "view", 50: "command bar (ribbon)", 59: "chart", 60: "form", 61: "web resource", 62: "site map" };
    const NO_OP_LOADER =
        "/* Toolbox 1.0.0.3 and earlier: replaced by bbr_/toolbox/loader.js. This file is kept\n" +
        "   only because an old command bar button still references it; it does nothing. */\n" +
        "function d3tToolboxDisplayRule() { return false; }\n" +
        "function d3tToolboxNoop() { }\n";

    const clientUrl = (window.Xrm && Xrm.Utility && Xrm.Utility.getGlobalContext)
        ? Xrm.Utility.getGlobalContext().getClientUrl()
        : window.location.origin;
    const api = `${clientUrl}/api/data/v9.2`;
    const odata = { "Accept": "application/json", "OData-MaxVersion": "4.0", "OData-Version": "4.0" };
    const write = { ...odata, "Content-Type": "application/json" };

    async function call(method, path, body) {
        const res = await fetch(api + path, {
            method, credentials: "same-origin",
            headers: body === undefined ? odata : write,
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        if (!res.ok) {
            let msg = `${res.status}`;
            try { msg += " " + ((await res.json()).error?.message || ""); } catch (e) { /* no body */ }
            const err = new Error(msg.trim()); err.status = res.status; throw err;
        }
        return res.status === 204 ? null : res.json();
    }

    // ---- 1. The old solution still installed? Then deleting it is the fix. ----
    const sols = (await call("GET", "/solutions?$select=uniquename,friendlyname,version,ismanaged" +
        "&$expand=publisherid($select=uniquename,customizationprefix)" +
        "&$filter=uniquename eq 'D3ToolsToolbox'")).value;
    const oldSols = sols.filter(s => (s.publisherid?.customizationprefix || "").toLowerCase() === "d3t");
    if (oldSols.length) {
        console.table(oldSols.map(s => ({ solution: s.friendlyname, version: s.version, managed: s.ismanaged, publisher: s.publisherid?.uniquename })));
        console.warn("Toolbox cleanup: the old solution is still installed. Delete it in make.powerapps.com -> Solutions, " +
            "then import D3ToolsToolbox_<version>_managed.zip again and run this script once more. Nothing was changed.");
        return;
    }

    // ---- 2. What is left behind ----
    const wrs = (await call("GET", `/webresourceset?$select=webresourceid,name,ismanaged&$filter=startswith(name,'${OLD_PREFIX}')`)).value;
    let column = null;
    try {
        column = await call("GET", `/EntityDefinitions(LogicalName='systemuser')/Attributes(LogicalName='${OLD_COLUMN}')?$select=LogicalName,IsManaged`);
    } catch (e) {
        if (e.status !== 404) throw e;
    }

    const publisher = (await call("GET", `/publishers?$select=publisherid,uniquename,customizationprefix&$filter=uniquename eq '${OLD_PUBLISHER}'`)).value[0] || null;

    // The loader goes last: the other files don't depend on anything.
    wrs.sort((a, b) => (a.name === OLD_LOADER) - (b.name === OLD_LOADER));
    const plan = wrs.map(w => ({
        what: w.name,
        managed: w.ismanaged,
        action: w.name === OLD_LOADER ? "delete (if something still points at it: replace with a loader that does nothing)" : "delete"
    }));
    if (column) plan.push({ what: `User column ${OLD_COLUMN}`, managed: column.IsManaged, action: DELETE_OLD_COLUMN ? "delete" : "keep (DELETE_OLD_COLUMN = false)" });
    if (publisher) plan.push({ what: `Publisher ${publisher.uniquename} (prefix ${publisher.customizationprefix})`, managed: false, action: DELETE_OLD_PUBLISHER ? "delete" : "keep (DELETE_OLD_PUBLISHER = false)" });

    if (!plan.length) {
        console.log("Toolbox cleanup: nothing from Toolbox 1.0.0.3 or earlier is left. Nothing to do.");
        return;
    }
    console.log("Toolbox cleanup: left behind by Toolbox 1.0.0.3 or earlier:");
    console.table(plan);
    if (plan.some(p => p.managed)) {
        console.warn("Toolbox cleanup: some of these are managed, so a solution still owns them. Delete that solution in Solutions instead. Nothing was changed.");
        return;
    }
    if (DRY_RUN) {
        console.log("Toolbox cleanup: DRY RUN - nothing changed. Set DRY_RUN = false and run again to apply the actions above.");
        return;
    }
    const asked = Date.now();
    if (!confirm(`Apply the ${plan.length} action(s) listed in the console to ${clientUrl}?`)) {
        console.warn(Date.now() - asked < 100
            ? "Toolbox cleanup: the confirm box was blocked by the browser, so nothing was changed. Reload the page and run the script again."
            : "Toolbox cleanup: cancelled, nothing changed.");
        return;
    }

    // ---- 3. Apply ----
    const done = [], failed = [];
    let loaderKept = false;
    for (const w of wrs) {
        try {
            await call("DELETE", `/webresourceset(${w.webresourceid})`);
            done.push({ what: w.name, result: "deleted" });
        } catch (e) {
            if (w.name !== OLD_LOADER) { failed.push({ what: w.name, error: e.message.slice(0, 300) }); continue; }
            // Something still points at the old loader. Say what, and make it do nothing.
            let holders = "";
            try {
                const deps = (await call("GET", `/RetrieveDependenciesForDelete(ObjectId=${w.webresourceid},ComponentType=61)`)).value || [];
                holders = [...new Set(deps.map(d => COMPONENT[d.dependentcomponenttype] || `component type ${d.dependentcomponenttype}`))].join(", ");
            } catch (e2) { /* the reason from the delete is enough */ }
            try {
                await call("PATCH", `/webresourceset(${w.webresourceid})`, { content: btoa(NO_OP_LOADER) });
                await call("POST", "/PublishXml", {
                    ParameterXml: `<importexportxml><webresources><webresource>{${w.webresourceid}}</webresource></webresources></importexportxml>`
                });
                loaderKept = true;
                done.push({ what: w.name, result: `not deletable${holders ? ` (used by: ${holders})` : ""}; replaced with a loader that does nothing and published` });
            } catch (e3) {
                failed.push({ what: w.name, error: `${e.message.slice(0, 200)} / replacing it failed too: ${e3.message.slice(0, 200)}` });
            }
        }
    }
    if (column && DELETE_OLD_COLUMN) {
        try {
            await call("DELETE", `/EntityDefinitions(LogicalName='systemuser')/Attributes(LogicalName='${OLD_COLUMN}')`);
            done.push({ what: `User column ${OLD_COLUMN}`, result: "deleted" });
        } catch (e) {
            failed.push({ what: `User column ${OLD_COLUMN}`, error: e.message.slice(0, 300) });
        }
    }

    if (publisher && DELETE_OLD_PUBLISHER) {
        try {
            await call("DELETE", `/publishers(${publisher.publisherid})`);
            done.push({ what: `Publisher ${publisher.uniquename}`, result: "deleted" });
        } catch (e) {
            failed.push({ what: `Publisher ${publisher.uniquename}`, error: e.message.slice(0, 300) });
        }
    }

    console.log(`Toolbox cleanup: done. ${done.length} changed, ${failed.length} failed.`);
    if (done.length) console.table(done);
    if (failed.length) {
        console.error("Toolbox cleanup: these were not changed:");
        console.table(failed);
    } else {
        console.log("Toolbox cleanup: reload the app (Ctrl+F5). The old d3t_showtoolbox request is gone.");
    }
    if (loaderKept) {
        console.log("Toolbox cleanup: d3t_/toolbox/loader.js stays as an empty file because the old hidden command bar button " +
            "(ids d3t.ApplicationRibbon.*) still references it. It does nothing. To remove it too, remove those buttons " +
            "from the application ribbon with a ribbon editor, then run this script again.");
    }
})();
