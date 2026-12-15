package tm.gapjyk

import org.junit.Assert.*
import org.junit.Test

class CategoryTest {
    @Test fun newerDeletionWinsOverExistingCategory() {
        val local = Cat("Geýim", "expense", 10)
        assertTrue(Cat("Geýim", "expense", 20, deleted = true).shouldReplace(local))
        assertFalse(Cat("Geýim", "expense", 5, deleted = true).shouldReplace(local))
    }

    @Test fun oldCategoryCannotRestoreDeletion() {
        val deleted = Cat("Ulag", "expense", 20, deleted = true)
        assertFalse(Cat("Ulag", "expense", 10).shouldReplace(deleted))
        assertFalse(Cat("Ulag", "expense", 20).shouldReplace(deleted))
        assertTrue(Cat("Ulag", "expense", 21).shouldReplace(deleted))
    }
}