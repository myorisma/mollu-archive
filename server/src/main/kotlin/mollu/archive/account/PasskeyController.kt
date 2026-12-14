package mollu.archive.account

import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.jooq.tables.references.USER_CREDENTIALS
import mollu.archive.security.CurrentMember
import mollu.archive.security.PasskeyLabelFilter
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.web.webauthn.api.CredentialRecord
import org.springframework.security.web.webauthn.api.ImmutableCredentialRecord
import org.springframework.security.web.webauthn.management.PublicKeyCredentialUserEntityRepository
import org.springframework.security.web.webauthn.management.UserCredentialRepository
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * The member's passkeys (spec 3.2, 8): the list 내 정보 shows, renaming one, and deleting one,
 * which is allowed at any time. Registering one is the framework's (`POST /webauthn/register/options`, then
 * `POST /webauthn/register`). Members only (SecurityConfig).
 *
 * A member's passkeys are the credentials of the user entity named by the member number (V23).
 */
@RestController
@RequestMapping("/api/v1/me/passkeys")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PasskeyController(
    private val userEntities: PublicKeyCredentialUserEntityRepository,
    private val credentials: UserCredentialRepository,
    private val current: CurrentMember,
    private val dsl: DSLContext,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "The member's passkeys, oldest first.",
        content = [Content(array = ArraySchema(schema = Schema(implementation = PasskeyResponse::class)))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun passkeys(): List<PasskeyResponse> =
        own()
            .sortedWith(compareBy(nullsFirst()) { it.created })
            .map {
                PasskeyResponse(
                    id = it.credentialId.toBase64UrlString(),
                    label = it.label,
                    createdAt = it.created,
                    lastUsedAt = it.lastUsed,
                )
            }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The passkey is deleted; it signs in no more.")
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `passkeyNotFound`. The member has no passkey with this id (another member's included).",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun deletePasskey(
        @PathVariable id: String,
    ) {
        val passkey =
            own().firstOrNull { it.credentialId.toBase64UrlString() == id }
                ?: throw AccountException(AccountError.PASSKEY_NOT_FOUND)
        credentials.delete(passkey.credentialId)
    }

    /**
     * Renames one of the member's passkeys (spec 8, 2026-12-14), under the registration's name rule
     * ([PasskeyLabelFilter.parse]). The framework's `save` writes every column back, and inserts
     * the record when no row was updated, so the row is locked first: a sign-in meanwhile cannot
     * lose its use count, and a passkey deleted meanwhile is not brought back (404 then). A sign-in
     * that read the row before the lock may still write the old label back with its count (spec 8).
     */
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    @ApiResponse(responseCode = "204", description = "The passkey has its new name.")
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidPasskeyLabel`. Without a `code`: the body is not readable.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `passkeyNotFound`. The member has no passkey with this id (another member's included).",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun renamePasskey(
        @PathVariable id: String,
        @RequestBody body: PasskeyRenameRequest,
    ) {
        val label = PasskeyLabelFilter.parse(body.label) ?: throw AccountException(AccountError.INVALID_PASSKEY_LABEL)
        val locked =
            dsl
                .select(USER_CREDENTIALS.CREDENTIAL_ID)
                .from(USER_CREDENTIALS)
                .where(USER_CREDENTIALS.CREDENTIAL_ID.eq(id))
                .forUpdate()
                .fetchOne()
        val passkey =
            locked?.let { own().firstOrNull { it.credentialId.toBase64UrlString() == id } }
                ?: throw AccountException(AccountError.PASSKEY_NOT_FOUND)
        credentials.save(ImmutableCredentialRecord.fromCredentialRecord(passkey).label(label).build())
    }

    /** The credentials of the member's user entity; none when the member never registered one. */
    private fun own(): List<CredentialRecord> {
        val memberId = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
        val entity = userEntities.findByUsername(memberId.toString()) ?: return emptyList()
        return credentials.findByUserId(entity.id)
    }
}
