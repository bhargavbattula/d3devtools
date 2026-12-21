/*
 * Remove what Toolbox 1.0.0.3 and earlier left in an environment.
 *
 * Those versions used a "d3tools" publisher and the d3t_ prefix. An unmanaged
 * import of them leaves its parts behind after the solution is deleted:
 *   - a hidden command bar button on the application ribbon (ids d3t.*),
 *     which loads d3t_/toolbox/loader.js on every form and view, and that
 *     loader asks for the old d3t_showtoolbox column;
 *   - the d3t_/toolbox/* web resources;
 *   - the d3t_showtoolbox column on the User table;
 *   - the "d3tools" publisher.
 * This script removes all of them. 1.0.0.4 and later use bbr_ and are not
 * touched.
 *
 * The buttons are removed the way ribbon editors do it: the application
 * ribbon is exported through a temporary unmanaged solution, the d3t.*
 * elements are taken out, and it is imported back and published. Everything
 * else on the application ribbon is imported back unchanged. Before that the
 * export is downloaded as a backup (Toolbox-ribbon-backup-*.zip): importing
 * it in Solutions puts the ribbon back exactly as it was. The temporary
 * solution is deleted afterwards; that never deletes its components.
 *
 * If the old solution is still installed, or anything here is managed, the
 * script stops: delete that solution in Solutions instead.
 *
 * HOW TO RUN
 *   1. Open the environment in the browser (any page of a model-driven app),
 *      signed in as a System Administrator or System Customizer.
 *   2. Press F12 -> Console, paste this whole file, press Enter.
 *   3. The first run is a DRY RUN: it only lists what it would remove.
 *      To really remove it, set DRY_RUN = false below and run it again.
 *   4. Reload the app (Ctrl+F5).
 *
 * Runs against the environment of the current browser tab only. Uses the
 * signed-in session; no tokens or passwords needed.
 */
(async () => {
    // ---------------- settings ----------------
    const DRY_RUN = true;               // true = only list; false = remove
    const REMOVE_OLD_BUTTONS = true;    // remove the d3t.* buttons from the application ribbon
    const DELETE_OLD_COLUMN = true;     // delete the old d3t_showtoolbox column
    const DELETE_OLD_PUBLISHER = true;  // delete the old "d3tools" publisher
    const DOWNLOAD_BACKUP = true;       // download the application ribbon before changing it
    // ------------------------------------------
    const OLD_PREFIX = "d3t_/toolbox/";
    const OLD_LOADER = "d3t_/toolbox/loader.js";
    const OLD_COLUMN = "d3t_showtoolbox";
    const OLD_PUBLISHER = "d3tools";
    const OLD_RIBBON_ID = /^d3t\./;
    const TEMP_SOLUTION = "BBRToolboxRibbonCleanup";
    const COMPONENT = { 1: "table", 2: "column", 26: "view", 48: "command", 50: "application ribbon", 52: "ribbon rule", 55: "ribbon", 59: "chart", 60: "form", 61: "web resource", 62: "site map" };
    const NO_OP_LOADER =
        "/* Toolbox 1.0.0.3 and earlier: replaced by bbr_/toolbox/loader.js. Kept only because an old\n" +
        "   command bar button still references it; it does nothing. */\n" +
        "function d3tToolboxDisplayRule() { return false; }\n" +
        "function d3tToolboxNoop() { }\n";

    const log = (...a) => console.log("Toolbox cleanup:", ...a);
    const warn = (...a) => console.warn("Toolbox cleanup:", ...a);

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
        if (res.status === 204) return null;
        const text = await res.text();
        return text ? JSON.parse(text) : null;
    }

    // ---------------- zip (Dataverse exports solutions as deflated zips) ----------------
    const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
    const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const through = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
    const b64ToBytes = (b64) => { const s = atob(String(b64).replace(/\s+/g, "")); const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; };
    const bytesToB64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
    const u16 = (b, o) => b[o] | (b[o + 1] << 8);
    const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
    async function readZip(b) {
        let e = -1;
        for (let i = b.length - 22; i >= 0 && i > b.length - 22 - 65536; i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
        if (e < 0) throw new Error("The export is not a zip.");
        const out = [];
        let p = u32(b, e + 16);
        for (let n = u16(b, e + 10); n > 0; n--) {
            const method = u16(b, p + 10), size = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
            const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
            const off = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
            const raw = b.subarray(off, off + size);
            if (!name.endsWith("/")) out.push({ name, data: method === 0 ? new Uint8Array(raw) : await through(raw, new DecompressionStream("deflate-raw")) });
            p += 46 + nl + xl + cl;
        }
        return out;
    }
    async function writeZip(files) {
        const w16 = (n) => [n & 0xFF, (n >>> 8) & 0xFF], w32 = (n) => [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF];
        const chunks = [], central = []; let off = 0;
        for (const f of files) {
            const name = new TextEncoder().encode(f.name), data = f.data, z = await through(data, new CompressionStream("deflate-raw"));
            const deflate = z.length < data.length, body = deflate ? z : data, m = deflate ? 8 : 0, crc = crc32(data);
            const local = [...w32(0x04034b50), ...w16(20), ...w16(0x0800), ...w16(m), ...w16(0), ...w16(0), ...w32(crc), ...w32(body.length), ...w32(data.length), ...w16(name.length), ...w16(0)];
            chunks.push(new Uint8Array(local), name, body);
            central.push(new Uint8Array([...w32(0x02014b50), ...w16(20), ...w16(20), ...w16(0x0800), ...w16(m), ...w16(0), ...w16(0), ...w32(crc), ...w32(body.length), ...w32(data.length), ...w16(name.length), ...w16(0), ...w16(0), ...w16(0), ...w16(0), ...w32(0), ...w32(off)]), name);
            off += local.length + name.length + body.length;
        }
        const cdSize = central.reduce((n, c) => n + c.length, 0);
        chunks.push(...central, new Uint8Array([...w32(0x06054b50), ...w16(0), ...w16(0), ...w16(files.length), ...w16(files.length), ...w32(cdSize), ...w32(off), ...w16(0)]));
        const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0)); let q = 0;
        for (const c of chunks) { out.set(c, q); q += c.length; }
        return out;
    }

    // ---------------- 1. The old solution still installed? ----------------
    const sols = (await call("GET", "/solutions?$select=uniquename,friendlyname,version,ismanaged" +
        "&$expand=publisherid($select=uniquename,customizationprefix)" +
        "&$filter=uniquename eq 'D3ToolsToolbox'")).value;
    const oldSols = sols.filter(s => (s.publisherid?.customizationprefix || "").toLowerCase() === "d3t");
    if (oldSols.length) {
        console.table(oldSols.map(s => ({ solution: s.friendlyname, version: s.version, managed: s.ismanaged, publisher: s.publisherid?.uniquename })));
        warn("the old solution is still installed. Delete it in make.powerapps.com -> Solutions, then import " +
            "D3ToolsToolbox_<version>_managed.zip again and run this script once more. Nothing was changed.");
        return;
    }

    // ---------------- 2. What is left behind ----------------
    const wrs = (await call("GET", `/webresourceset?$select=webresourceid,name,ismanaged&$filter=startswith(name,'${OLD_PREFIX}')`)).value;
    const loader = wrs.find(w => w.name === OLD_LOADER) || null;
    let column = null;
    try {
        column = await call("GET", `/EntityDefinitions(LogicalName='systemuser')/Attributes(LogicalName='${OLD_COLUMN}')?$select=LogicalName,IsManaged`);
    } catch (e) { if (e.status !== 404) throw e; }
    const publisher = (await call("GET", `/publishers?$select=publisherid,uniquename,customizationprefix&$filter=uniquename eq '${OLD_PUBLISHER}'`)).value[0] || null;

    async function loaderDependents() {
        if (!loader) return [];
        try {
            return (await call("GET", `/RetrieveDependenciesForDelete(ObjectId=${loader.webresourceid},ComponentType=61)`)).value || [];
        } catch (e) { warn("could not read what uses the old loader:", e.message); return []; }
    }
    const describe = (deps) => [...new Set(deps.map(d => COMPONENT[d.dependentcomponenttype] || `component type ${d.dependentcomponenttype}`))].join(", ");
    const deps = await loaderDependents();

    const plan = [];
    if (deps.length) plan.push({ what: "Old command bar buttons (d3t.*) on the application ribbon", managed: false, action: REMOVE_OLD_BUTTONS ? "remove (backup downloads first)" : "keep (REMOVE_OLD_BUTTONS = false)" });
    for (const w of wrs) plan.push({ what: w.name, managed: w.ismanaged, action: "delete" });
    if (column) plan.push({ what: `User column ${OLD_COLUMN}`, managed: column.IsManaged, action: DELETE_OLD_COLUMN ? "delete" : "keep (DELETE_OLD_COLUMN = false)" });
    if (publisher) plan.push({ what: `Publisher ${publisher.uniquename} (prefix ${publisher.customizationprefix})`, managed: false, action: DELETE_OLD_PUBLISHER ? "delete" : "keep (DELETE_OLD_PUBLISHER = false)" });

    if (!plan.length) { log("nothing from Toolbox 1.0.0.3 or earlier is left. Nothing to do."); return; }
    log("left behind by Toolbox 1.0.0.3 or earlier:");
    console.table(plan);
    if (deps.length) log(`the old loader is used by: ${describe(deps)}.`);
    if (plan.some(p => p.managed)) { warn("some of these are managed, so a solution still owns them. Delete that solution in Solutions instead. Nothing was changed."); return; }
    if (DRY_RUN) { log("DRY RUN - nothing changed. Set DRY_RUN = false and run again to remove the items above."); return; }
    const asked = Date.now();
    if (!confirm(`Remove the ${plan.length} item(s) listed in the console from ${clientUrl}?`)) {
        warn(Date.now() - asked < 100
            ? "the confirm box was blocked by the browser, so nothing was changed. Reload the page and run the script again."
            : "cancelled, nothing changed.");
        return;
    }

    const done = [], failed = [];

    // ---------------- 3. The old buttons ----------------
    async function removeOldButtons() {
        // A working solution holding the application ribbon. Its publisher must be
        // editable: publishers of managed solutions (BBR, once a managed Toolbox or
        // LevelSide is installed) are read-only. The environment's default
        // publisher always is editable.
        const pubs = (await call("GET", "/publishers?$select=publisherid,uniquename,customizationprefix,isreadonly&$filter=isreadonly eq false&$top=100")).value
            .filter(p => p.uniquename !== OLD_PUBLISHER && p.uniquename !== "MicrosoftCorporation");
        const pub = pubs.find(p => /^DefaultPublisher/i.test(p.uniquename)) || pubs[0];
        if (!pub) throw new Error("no editable publisher to create the working solution with.");
        let tempId = (await call("GET", `/solutions?$select=solutionid&$filter=uniquename eq '${TEMP_SOLUTION}'`)).value[0]?.solutionid;
        if (!tempId) {
            await call("POST", "/solutions", {
                uniquename: TEMP_SOLUTION, friendlyname: "Toolbox ribbon cleanup (temporary)", version: "1.0.0.0",
                "publisherid@odata.bind": `/publishers(${pub.publisherid})`
            });
            tempId = (await call("GET", `/solutions?$select=solutionid&$filter=uniquename eq '${TEMP_SOLUTION}'`)).value[0]?.solutionid;
        }
        try {
            // The application ribbon is a ribbon customization (component 50) with no table.
            // Try the one the loader's dependency names first, then the others, until the
            // export carries the old buttons.
            const ids = deps.filter(d => d.dependentcomponenttype === 50).map(d => d.dependentcomponentobjectid);
            try {
                const rcs = (await call("GET", "/ribboncustomizations?$select=ribboncustomizationid,entity")).value || [];
                for (const r of rcs) if (!r.entity && !ids.includes(r.ribboncustomizationid)) ids.push(r.ribboncustomizationid);
            } catch (e) { /* only the dependency's id then */ }
            if (!ids.length) throw new Error("couldn't find the application ribbon to export.");

            let exportBytes = null, files = null, cust = null;
            for (const id of ids) {
                try {
                    await call("POST", "/AddSolutionComponent", {
                        ComponentId: id, ComponentType: 50, SolutionUniqueName: TEMP_SOLUTION,
                        AddRequiredComponents: false, DoNotIncludeSubcomponents: false
                    });
                } catch (e) { continue; }
                const ex = await call("POST", "/ExportSolution", { SolutionName: TEMP_SOLUTION, Managed: false });
                const bytes = b64ToBytes(ex.ExportSolutionFile);
                const entries = await readZip(bytes);
                const c = entries.find(f => f.name === "customizations.xml");
                if (c && /Id="d3t\./.test(new TextDecoder().decode(c.data))) { exportBytes = bytes; files = entries; cust = c; break; }
            }
            if (!cust) throw new Error("the exported application ribbon doesn't contain the old d3t.* buttons.");

            if (DOWNLOAD_BACKUP) {
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob([exportBytes], { type: "application/zip" }));
                a.download = `Toolbox-ribbon-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.zip`;
                document.body.appendChild(a); a.click(); a.remove();
                log(`downloaded a backup of the application ribbon: ${a.download}. Importing it in Solutions restores the ribbon as it was.`);
            }

            // Take the d3t.* elements out of the application ribbon, nothing else.
            const doc = new DOMParser().parseFromString(new TextDecoder().decode(cust.data), "application/xml");
            if (doc.getElementsByTagName("parsererror").length) throw new Error("couldn't read the exported customizations.xml.");
            const ribbon = [...doc.documentElement.children].find(el => el.localName === "RibbonDiffXml");
            if (!ribbon) throw new Error("the export has no application ribbon.");
            const removed = [];
            for (const el of [...ribbon.getElementsByTagName("*")]) {
                const id = el.getAttribute("Id");
                // ribbon.contains: skip what went with an element removed before it.
                if (id && OLD_RIBBON_ID.test(id) && ["CustomAction", "CommandDefinition", "DisplayRule", "EnableRule", "LocLabel"].includes(el.localName) && ribbon.contains(el)) {
                    removed.push(`${el.localName} ${id}`);
                    el.parentNode.removeChild(el);
                }
            }
            if (!removed.length) throw new Error("found no d3t.* elements to remove.");
            const leftover = [...ribbon.getElementsByTagName("*")].filter(el => OLD_RIBBON_ID.test(el.getAttribute("Id") || ""));
            if (leftover.length) throw new Error(`d3t.* elements of an unexpected kind are left: ${leftover.map(e => e.localName).join(", ")}.`);
            cust.data = new TextEncoder().encode('<?xml version="1.0" encoding="utf-8"?>\n' + new XMLSerializer().serializeToString(doc.documentElement));
            log(`removing ${removed.length} element(s) from the application ribbon:`, removed);

            const zip = await writeZip(files);
            await call("POST", "/ImportSolution", {
                OverwriteUnmanagedCustomizations: true, PublishWorkflows: false,
                CustomizationFile: bytesToB64(zip), ImportJobId: crypto.randomUUID()
            });
            await call("POST", "/PublishXml", { ParameterXml: "<importexportxml><ribbons><ribbon></ribbon></ribbons></importexportxml>" });
            done.push({ what: "Old command bar buttons (d3t.*)", result: `removed ${removed.length} element(s) and published` });
        } finally {
            // Deleting an unmanaged solution leaves its components in place.
            if (tempId) await call("DELETE", `/solutions(${tempId})`).catch(e => warn("couldn't delete the temporary solution", TEMP_SOLUTION, e.message));
        }
    }
    if (deps.length && REMOVE_OLD_BUTTONS) {
        try { await removeOldButtons(); } catch (e) { failed.push({ what: "Old command bar buttons (d3t.*)", error: e.message.slice(0, 300) }); }
    }

    // ---------------- 4. Web resources: the loader last ----------------
    wrs.sort((a, b) => (a.name === OLD_LOADER) - (b.name === OLD_LOADER));
    for (const w of wrs) {
        try {
            await call("DELETE", `/webresourceset(${w.webresourceid})`);
            done.push({ what: w.name, result: "deleted" });
        } catch (e) {
            if (w.name !== OLD_LOADER) { failed.push({ what: w.name, error: e.message.slice(0, 300) }); continue; }
            // Still referenced: make it do nothing, so the old column is no longer asked for.
            const still = await loaderDependents();
            try {
                await call("PATCH", `/webresourceset(${w.webresourceid})`, { content: btoa(NO_OP_LOADER) });
                await call("POST", "/PublishXml", { ParameterXml: `<importexportxml><webresources><webresource>{${w.webresourceid}}</webresource></webresources></importexportxml>` });
                failed.push({ what: w.name, error: `not deletable${still.length ? ` (still used by: ${describe(still)})` : ""}; replaced with a loader that does nothing instead` });
            } catch (e3) {
                failed.push({ what: w.name, error: `${e.message.slice(0, 200)} / replacing it failed too: ${e3.message.slice(0, 200)}` });
            }
        }
    }

    // ---------------- 5. Column and publisher ----------------
    if (column && DELETE_OLD_COLUMN) {
        try {
            await call("DELETE", `/EntityDefinitions(LogicalName='systemuser')/Attributes(LogicalName='${OLD_COLUMN}')`);
            done.push({ what: `User column ${OLD_COLUMN}`, result: "deleted" });
        } catch (e) { failed.push({ what: `User column ${OLD_COLUMN}`, error: e.message.slice(0, 300) }); }
    }
    if (publisher && DELETE_OLD_PUBLISHER) {
        try {
            await call("DELETE", `/publishers(${publisher.publisherid})`);
            done.push({ what: `Publisher ${publisher.uniquename}`, result: "deleted" });
        } catch (e) { failed.push({ what: `Publisher ${publisher.uniquename}`, error: e.message.slice(0, 300) }); }
    }

    log(`done. ${done.length} removed, ${failed.length} not.`);
    if (done.length) console.table(done);
    if (failed.length) {
        console.error("Toolbox cleanup: these were not removed:");
        console.table(failed);
    } else {
        log("everything is removed. Reload the app (Ctrl+F5).");
    }
})();
