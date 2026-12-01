package mollu.archive.tactic

import jakarta.persistence.AttributeConverter
import jakarta.persistence.Converter
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain

// The code columns of `tactics` (plan step 6, section 5 "JPA"). Like the account codes (step 5),
// JPA writes the lowercase code: `@Enumerated(STRING)` would write the constant name, which the
// check constraints of V5 reject. An unknown code in a row is a broken row, not a null.

/** Writes [code] and reads it back with [fromCode]. [name] says which code a broken row holds. */
abstract class CodeColumnConverter<E : Any>(
    private val name: String,
    private val code: (E) -> String,
    private val fromCode: (String) -> E?,
) : AttributeConverter<E, String> {
    override fun convertToDatabaseColumn(attribute: E?): String? = attribute?.let(code)

    override fun convertToEntityAttribute(dbData: String?): E? =
        dbData?.let { fromCode(it) ?: throw IllegalStateException("Unknown $name \"$it\"") }
}

@Converter
class ContentConverter : CodeColumnConverter<Content>("content", Content::code, { Content.fromCode(it) })

@Converter
class TerrainConverter : CodeColumnConverter<Terrain>("terrain", Terrain::code, { Terrain.fromCode(it) })

@Converter
class ArmorTypeConverter : CodeColumnConverter<ArmorType>("armor type", ArmorType::code, { ArmorType.fromCode(it) })

@Converter
class DifficultyConverter : CodeColumnConverter<Difficulty>("difficulty", Difficulty::code, { Difficulty.fromCode(it) })

@Converter
class VisibilityConverter : CodeColumnConverter<Visibility>("visibility", Visibility::code, { Visibility.fromCode(it) })
