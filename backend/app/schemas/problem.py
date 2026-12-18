"""
FastAC — Problem Input Schema and Validation
Validates, normalizes, and sanitizes incoming coding problem requests.
"""

from typing import List, Optional
from enum import Enum
from pydantic import BaseModel, Field, field_validator


class SupportedLanguage(str, Enum):
    CPP = "cpp"
    PYTHON = "python"
    JAVA = "java"
    C = "c"
    JAVASCRIPT = "javascript"
    TYPESCRIPT = "typescript"
    GO = "go"
    SQL = "sql"
    HTML = "html"
    CSS = "css"
    CSHARP = "csharp"


LANGUAGE_ALIASES = {
    "c++": SupportedLanguage.CPP,
    "cpp": SupportedLanguage.CPP,
    "cp+": SupportedLanguage.CPP,
    "c+": SupportedLanguage.CPP,
    "cplusplus": SupportedLanguage.CPP,
    "c_cpp": SupportedLanguage.CPP,
    "c++14": SupportedLanguage.CPP,
    "c++17": SupportedLanguage.CPP,
    "c++20": SupportedLanguage.CPP,
    "c++ 14": SupportedLanguage.CPP,
    "c++ 17": SupportedLanguage.CPP,
    "c++ 20": SupportedLanguage.CPP,
    "c++ (gcc)": SupportedLanguage.CPP,
    "python": SupportedLanguage.PYTHON,
    "py": SupportedLanguage.PYTHON,
    "python3": SupportedLanguage.PYTHON,
    "python 3": SupportedLanguage.PYTHON,
    "pypy": SupportedLanguage.PYTHON,
    "pypy3": SupportedLanguage.PYTHON,
    "java": SupportedLanguage.JAVA,
    "java8": SupportedLanguage.JAVA,
    "java11": SupportedLanguage.JAVA,
    "java17": SupportedLanguage.JAVA,
    "c": SupportedLanguage.C,
    "c (gcc)": SupportedLanguage.C,
    "c#": SupportedLanguage.CSHARP,
    "csharp": SupportedLanguage.CSHARP,
    "cs": SupportedLanguage.CSHARP,
    ".cs": SupportedLanguage.CSHARP,
    "c-sharp": SupportedLanguage.CSHARP,
    "c_sharp": SupportedLanguage.CSHARP,
    "dotnet": SupportedLanguage.CSHARP,
    ".net": SupportedLanguage.CSHARP,
    "aspnet": SupportedLanguage.CSHARP,
    "asp.net": SupportedLanguage.CSHARP,
    "asp.net core": SupportedLanguage.CSHARP,
    "csharp10": SupportedLanguage.CSHARP,
    "csharp12": SupportedLanguage.CSHARP,
    "javascript": SupportedLanguage.JAVASCRIPT,
    "js": SupportedLanguage.JAVASCRIPT,
    "jsx": SupportedLanguage.JAVASCRIPT,
    "node": SupportedLanguage.JAVASCRIPT,
    "nodejs": SupportedLanguage.JAVASCRIPT,
    "typescript": SupportedLanguage.TYPESCRIPT,
    "ts": SupportedLanguage.TYPESCRIPT,
    "tsx": SupportedLanguage.TYPESCRIPT,
    "go": SupportedLanguage.GO,
    "golang": SupportedLanguage.GO,
    "sql": SupportedLanguage.SQL,
    "mysql": SupportedLanguage.SQL,
    "postgresql": SupportedLanguage.SQL,
    "postgres": SupportedLanguage.SQL,
    "sqlite": SupportedLanguage.SQL,
    "html": SupportedLanguage.HTML,
    "css": SupportedLanguage.CSS,
    "scss": SupportedLanguage.CSS,
}


def normalize_language_str(lang: str) -> SupportedLanguage:
    clean = lang.strip().lower()
    if clean in LANGUAGE_ALIASES:
        return LANGUAGE_ALIASES[clean]
    if (
        clean.startswith("c++")
        or clean.startswith("cpp")
        or clean.startswith("cp")
        or clean in ["c+", "cp+", "cplusplus", "c_cpp", "c++14", "c++17", "c++20"]
    ):
        return SupportedLanguage.CPP
    if clean.startswith("python") or clean.startswith("py"):
        return SupportedLanguage.PYTHON
    if clean.startswith("java") and not clean.startswith("javascript"):
        return SupportedLanguage.JAVA
    if clean.startswith("ts") or "typescript" in clean:
        return SupportedLanguage.TYPESCRIPT
    if clean.startswith("js") or clean.startswith("node") or "javascript" in clean:
        return SupportedLanguage.JAVASCRIPT
    if "sql" in clean:
        return SupportedLanguage.SQL
    if "html" in clean:
        return SupportedLanguage.HTML
    if "css" in clean or "scss" in clean:
        return SupportedLanguage.CSS
    if (
        clean in ("c#", "csharp", "cs", ".cs", "c-sharp", "c_sharp")
        or "c#" in clean
        or "csharp" in clean
        or "dotnet" in clean
        or "aspnet" in clean
        or "asp.net" in clean
    ):
        return SupportedLanguage.CSHARP
    if clean == "c" or clean.startswith("c "):
        return SupportedLanguage.C
    if clean.startswith("go"):
        return SupportedLanguage.GO
    raise ValueError(
        f"Unsupported programming language: '{lang}'. "
        "Supported: cpp, python, java, c, csharp, javascript, typescript, go, sql, html, css"
    )


class ExampleCase(BaseModel):
    input: str = Field(..., description="Example standard input")
    output: str = Field(..., description="Expected standard output")
    explanation: Optional[str] = Field(default=None, description="Optional step explanation")


class ProblemRequest(BaseModel):
    title: str = Field(
        ...,
        min_length=1,
        max_length=200,
        description="Problem title (e.g., 'Number Mirror')",
    )
    problem_statement: str = Field(
        ...,
        min_length=5,
        max_length=50000,
        description="Full text of the problem description",
    )
    input_format: Optional[str] = Field(
        default=None,
        max_length=10000,
        description="Explanation of standard input structure",
    )
    output_format: Optional[str] = Field(
        default=None,
        max_length=10000,
        description="Explanation of expected output structure",
    )
    constraints: Optional[str] = Field(
        default=None,
        max_length=10000,
        description="Numerical bounds on variables (e.g., 1 <= N <= 10^5)",
    )
    examples: List[ExampleCase] = Field(
        default_factory=list,
        description="Sample input/output test cases",
    )
    selected_language: str = Field(
        default="cpp",
        description="Target programming language (cpp, python, java, c, javascript, typescript, go, sql, html, css)",
    )
    target_filename: Optional[str] = Field(
        default=None,
        max_length=260,
        description="Active workspace/editor filename when known (e.g. 'Codechef.java', 'queries.sql')",
    )
    language_dialect: Optional[str] = Field(
        default=None,
        max_length=64,
        description="Optional dialect or runtime flavor hint (e.g. 'postgresql', 'sqlite', 'mysql')",
    )
    starter_code: Optional[str] = Field(
        default=None,
        max_length=20000,
        description="Existing boilerplate or function signature in the editor to complete",
    )
    workspace_files: Optional[dict[str, str]] = Field(
        default=None,
        description="Multi-file project bundle { file_name: content } for multi-file workspace/lab problems",
    )
    platform: Optional[str] = Field(
        default="codechef",
        max_length=50,
        description="Source coding platform (e.g., codechef, leetcode)",
    )
    problem_url: Optional[str] = Field(
        default=None,
        max_length=500,
        description="Direct URL to problem statement",
    )
    course_id: Optional[str] = Field(
        default=None,
        max_length=100,
        description="Academic course or lab identifier (e.g., 'cu-pblj-sem5-2026')",
    )
    test_cases_context: Optional[str] = Field(
        default=None,
        max_length=15000,
        description="Optional visible test suite / grading test expectations captured from the platform",
    )

    @field_validator("title", "problem_statement")
    @classmethod
    def reject_whitespace_only(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Field cannot be empty or whitespace only")
        return v.strip()

    @field_validator("selected_language")
    @classmethod
    def validate_and_normalize_language(cls, v: str) -> str:
        return normalize_language_str(v).value

