// Offset paging (skip/limit) gets slower the deeper the page, because MongoDB still walks past every skipped document.
// So the depth is capped: nobody can ask for a page that needs more than MAX_SKIP documents skipped. The reported
// totalPages is capped the same way, so the "Next" button stops instead of showing the same last page again.
// To reach older records, narrow the search (status, dates, text) instead of paging.
const MAX_SKIP = 10000;

const getPagination = (query) => {
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
    const maxPage = Math.floor(MAX_SKIP / limit) + 1;
    const page = Math.min(maxPage, Math.max(1, Number.parseInt(query.page, 10) || 1));
    return { page, limit, skip: (page - 1) * limit, maxPage };
};

const paginationMeta = ({ page, limit, maxPage }, total) => ({
    page,
    limit,
    total,
    totalPages: Math.min(Math.ceil(total / limit), maxPage ?? Number.POSITIVE_INFINITY),
});

module.exports = { getPagination, paginationMeta, MAX_SKIP };
