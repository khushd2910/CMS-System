// Unit checks for the paging helper (no database needed).
const assert = require("node:assert/strict");
const { getPagination, paginationMeta, MAX_SKIP } = require("../utils/pagination");

(() => {
    assert.deepEqual(
        { page: getPagination({}).page, limit: getPagination({}).limit, skip: getPagination({}).skip },
        { page: 1, limit: 20, skip: 0 },
        "defaults are page 1, 20 per page"
    );
    assert.equal(getPagination({ page: "3", limit: "10" }).skip, 20, "normal paging is unchanged");
    assert.equal(getPagination({ limit: "5000" }).limit, 100, "the page size is still capped at 100");

    const deep = getPagination({ page: "99999", limit: "20" });
    assert.ok(deep.skip <= MAX_SKIP, "a very deep page is pulled back so the skip stays bounded");
    assert.equal(deep.page, deep.maxPage);

    const meta = paginationMeta(deep, 1000000);
    assert.equal(meta.totalPages, deep.maxPage, "totalPages stops at the last reachable page");
    assert.equal(paginationMeta({ page: 1, limit: 20 }, 45).totalPages, 3, "small result sets are unchanged");
    assert.equal(paginationMeta(getPagination({ limit: "20" }), 0).totalPages, 0, "no results means zero pages");
    console.log("pagination helper: 7 checks passed");
})();
