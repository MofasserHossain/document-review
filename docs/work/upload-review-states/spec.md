# Upload tracking and review status

The assignment's [API and recovery requirements](../../assignment-brief.md#1-api-nodejs--typescript) remain the contract. This change makes upload tracking durable and uses field decisions to show review progress.

| ID | Requirement |
|---|---|
| R1 | Rename the Prisma models and tables to Document, UploadDocument, DocumentVersion, ExtractionAttempt, ExtractedField, and FieldReview. Use uppercase database enum values for upload status, extraction status, and review decision. Use the uppercase Prisma enum names directly. Preserve lowercase statuses and review decisions at the HTTP boundary. |
| R2 | Track signed and multipart submissions with UploadDocument. Store the staging key and metadata there. A failed upload records its reason and creates no document version. Successful finalization atomically links one queued version to the completed upload. Repeated or concurrent finalize calls return the same version. |
| R3 | Show active and failed uploads in the upload UI. Hide completed upload cards. A revision upload shows progress alongside the existing version until accepted. The latest accepted revision follows queued, processing, and review. |
| R4 | Show review status based on the selected version's field decisions. Show In review with pending count or Review complete after all fields are handled. Keep older versions available and preserve the approved/corrected carry-over behavior. |
| R5 | Apply the replacement baseline to a disposable database and pass the integration and browser suites. The separately authorized reset is limited to this project’s local demo data. |

Transfer progress comes from the browser. The database stores lifecycle status and reasons, so an interrupted upload can be distinguished from a completed one after reload. An accepted PDF can fail extraction and be retried using its same version.
