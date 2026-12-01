# Phonet Exam redesign route inventory

The inventory follows the React Router definitions in [client/App.tsx](../../../client/App.tsx). The direction previews cover the signed-in shell, Library, and both kinds of Practice on desktop and mobile. The other rows document the implementation scope after a direction is chosen.

| URL | Surface | States and behavior to carry through |
| --- | --- | --- |
| `/` | Public landing | Signed-out and signed-in entry actions, interactive example flashcard, example downloads, public AI prompt generator. |
| `/share#<token>` | Shared set viewer | Live read-only set, sign-in requirement where configured, save to Library, invalid or revoked link. The route is `/share` and the token stays in the URL fragment. |
| `/sign-in` | Sign in and registration | Form switching, validation, submission and failure, preserved return destination. |
| `/forgot-password` | Request a password reset | Entry, sent confirmation, retry and service failure. |
| `/reset-password` | Reset password | Reset form, fragment token, invalid or expired link, success. |
| `/library` | Signed-in Library | Set and folder views, filtering, sorting and manual ordering, practice setup, resume, invites, item menus, local drafts, archive, import and AI handoff. |
| `/discover` | Published sets directory | Search and format filters, list and pagination, empty and failure states. |
| `/discover/:id` | Published set detail | Read-only preview, save live reference, make an editable copy. Both Discover URLs use `/discover/:id?`. |
| `/history` | Attempt history | Chronological and set-grouped views, filters and pagination, progress insights, resume and results entry points. |
| `/review/:id` | Spaced review | Deck due queue, daily limit and completion state, session start. |
| `/account` | Account settings | Reading size, password change and sign-out, backup download and restore with existing scope and confirmation. |
| `/sets/:id/view` | Saved live set | Read-only content, practice setup, unavailable and revoked access. |
| `/sets/:id/edit` | Existing set editor | Exam and flashcard editors, notation, validation and preview, sharing, worksheet entry, draft recovery, save conflicts and retry. |
| `/new/:kind/:draftId` | New set editor | Exam and flashcard drafts, imported content where routed to editing, validation, duplicate handling and explicit save. |
| `/practice/:id` | Practice, assessment and results | Single-choice and written exams, flashcard reveal and rating, timers, item map, notes and flags, save and recovery, submission, self-assessment, answer review, retries and review-set actions. |
| `/sets/:id/worksheet` | Printable worksheet | Worksheet, answer key or both, configurable writing lines, print/PDF layout, back links and access errors. |
| `/admin` | Admin user listing | Account search and pagination, admin-only navigation and authorization. |
| `/admin/users/:userId` | Admin user detail | Account and library details, sharing and copy controls where available. |
| `/admin/sets` | Admin set listing | Filters, listing and pagination, publishing entry points. |
| `/admin/sets/:setId` | Admin set detail | Set preview, publication, sharing and recipients. Both Admin set URLs use `/admin/sets/:setId?`. |
| `*` | Unknown URL | Redirect to landing. |

All protected routes retain their sign-in and return behavior. Admin routes retain the non-admin redirect. The root route boundary also covers session or route loading and unexpected route errors. Import, AI authoring, sharing management, practice setup, results, and answer review are inline views or dialogs on the routes above.
