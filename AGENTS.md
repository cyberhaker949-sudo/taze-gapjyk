<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Application rules
- Store shared web finance data in Cloud with family-scoped RLS; browser code uses the generated client so access is checked for every operation.
- Keep money calculations and shopping-state partitioning in src/lib/finance.ts and test business rules there to prevent inconsistencies between views.
- Paginate transaction reads in src/lib/data.ts so balances and exports include records beyond the Data API page limit.
- The Kotlin APK is built separately from the web app; web changes never update its binary automatically.
- Categories use persisted soft-delete records, not regenerated fallback lists, so removal preserves transaction history and survives synchronization.
- Sign every Android build (debug and release) with the committed android-app/keystore/gapjyk.jks and bump versionCode each release; a changed key blocks in-place updates on users' phones.
- Compare Android signing certificates before promising in-place updates; incompatible APKs require an export/import backup path to protect local data.
- Keep the browser's Android preview in isolated React state and reuse finance views; preview actions must never modify Cloud or phone records.
- Render Android connection controls in a separate preview component with explicit simulation feedback; browser controls must not imply a real phone connection.
- Route Android LAN requests through the connected Wi-Fi network and discover its default gateway; mobile-data routing and fixed hotspot addresses miss offline hotspots.
- Use stable full snapshots with timestamp-conditional Cloud writes and serialized sync runs; restored records, equal-time pages and overlapping sessions must not lose changes.
