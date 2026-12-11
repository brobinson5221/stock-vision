# ruff: noqa: INP001, S101 -- Pytest tests outside the installed package.
"""Run the browse cases the private page's TypeScript browser also runs."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from stock_vision.stocks.schemas import PageQuery, StockDataset
from stock_vision.stocks.service import browse_stocks

SHARED = json.loads((Path(__file__).parents[1] / "fixtures" / "browse_cases.json").read_text())
SOURCE = StockDataset(items=tuple(SHARED["items"]))


@pytest.mark.parametrize("case", SHARED["cases"], ids=lambda case: case["name"])
def test_shared_browse_case(case):
    if case.get("error") == "range":
        with pytest.raises(ValidationError):
            PageQuery(**case["query"])
        return
    page = browse_stocks(SOURCE, PageQuery(**case["query"]))
    assert [stock.symbol for stock in page.items] == case["symbols"]
    assert page.total == case["total"]
    assert list(page.sectors) == SHARED["sectors"]
