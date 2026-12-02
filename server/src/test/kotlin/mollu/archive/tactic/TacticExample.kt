package mollu.archive.tactic

import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import tools.jackson.databind.json.JsonMapper

/**
 * The spec 6.3 example document, IDs included, from the shared file
 * `src/test/resources/tactic/spec-6.3-example.json` (plan step 6, section 9, common). Step 7's
 * screen tests read the same file.
 */
object TacticExample {
    val json: String = testDocument("spec-6.3-example.json")

    fun document(): TacticDocument = TacticJson.mapper.readValue(json, TacticDocument::class.java)
}

/**
 * The read screen's test documents beside the example (plan step 7, section 8, common), shared
 * with the e2e seed. Their students are [TacticTestData.STUDENT_ROWS].
 */
object TacticReadDocuments {
    /**
     * Two parties (the second without a name), a basic block, a block without a target, a card
     * without a memo, a starting HP in bars, a time remaining with milliseconds, the two students
     * with one name in a block and its target, and student 20002 only as a target.
     */
    val twoParties: String = testDocument("read-two-parties.json")

    /**
     * Text at its limits without spaces: a 100-character custom label and divider label, a
     * 30-character party name, a 50-character variant, a 500-character memo, and 20 parties.
     */
    val longText: String = testDocument("read-long-text.json")
}

private fun testDocument(name: String): String =
    checkNotNull(TacticExample::class.java.getResource("/tactic/$name")) {
        "The test document $name is missing."
    }.readText()

/** One case of `tactic/composition-rules.json`: [errors] carry the paths of a save body. */
data class CompositionCase(
    val name: String,
    val document: TacticDocument,
    val errors: List<TacticError>,
) {
    override fun toString(): String = name
}

/**
 * The composition rules' cases (plan step 8, section 3.5; test 4), shared with the screen's rule
 * test so that the two cannot drift apart. The file's paths start at the document; these start
 * at the save body, as the validator writes them. [links] are the file's links of a student to its
 * other form, which the screen's test reads in place of the students the server knows.
 */
object CompositionRuleCases {
    private val root by lazy { JsonMapper.builder().build().readTree(testDocument("composition-rules.json")) }

    /** Student ID to the ID of its other form, as the file writes them. */
    val links: Map<Int, Int> by lazy {
        root["links"].values().associate { link -> link["studentId"].intValue() to link["linkedStudentId"].intValue() }
    }

    val all: List<CompositionCase> by lazy {
        root["cases"].values().map { case ->
            CompositionCase(
                name = case["name"].stringValue(),
                document = TacticJson.mapper.readValue(case["document"].toString(), TacticDocument::class.java),
                errors =
                    case["errors"].values().map { error ->
                        val code = error["reason"].stringValue()
                        TacticError(
                            checkNotNull(
                                TacticReason.entries.firstOrNull { it.code == code },
                            ) { "Unknown reason $code" },
                            "/tactic/document" + error["path"].stringValue(),
                        )
                    },
            )
        }
    }
}
