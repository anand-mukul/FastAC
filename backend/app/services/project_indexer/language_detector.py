"""
FastAC — Phase 7 Language & Framework Detector
Detects programming languages, build systems, and framework conventions (Spring Boot, FastAPI, etc.).
"""

import os
import re
from typing import Dict, List, Tuple


EXTENSION_LANGUAGE_MAP: Dict[str, str] = {
    ".java": "java",
    ".cs": "csharp",
    ".csproj": "xml",
    ".sln": "text",
    ".razor": "html",
    ".py": "python",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".c": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".h": "c",
    ".hpp": "cpp",
    ".go": "go",
    ".rs": "rust",
    ".kt": "kotlin",
    ".scala": "scala",
    ".xml": "xml",
    ".json": "json",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".properties": "properties",
    ".sql": "sql",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "scss",
    ".md": "markdown",
    ".gradle": "groovy",
}


class LanguageDetector:
    """Infers programming language, framework conventions, and test file designations."""

    @staticmethod
    def _clean_path_decorations(file_path: str) -> str:
        clean = re.sub(
            r"\s*[•·]\s*(?:\d+\s+(?:problems?|errors?|warnings?)\s+in\s+this\s+file|contains\s+emphasized\s+items|modified|readonly|untracked|ignored|deleted|added|renamed|git\b).*$",
            "",
            (file_path or "").strip(),
            flags=re.IGNORECASE,
        )
        clean = re.sub(r",\s*(?:readonly|modified|pinned|preview)\s*$", "", clean, flags=re.IGNORECASE)
        clean = re.sub(r"(\.[a-zA-Z0-9]{1,8})\s+\d+\+?\s*$", r"\1", clean)
        return clean.strip()

    @staticmethod
    def detect_language(file_path: str) -> str:
        """Returns normalized language name from file extension."""
        cleaned = LanguageDetector._clean_path_decorations(file_path)
        _, ext = os.path.splitext(cleaned.lower())
        return EXTENSION_LANGUAGE_MAP.get(ext, "text")

    @staticmethod
    def is_test_file(file_path: str) -> bool:
        """Identifies if a file is an automated test based on directory and naming conventions."""
        norm = LanguageDetector._clean_path_decorations(file_path).replace("\\", "/").lower()
        filename = os.path.basename(norm)

        # Directory conventions
        if "/test/" in norm or "/tests/" in norm or "/__tests__/" in norm or "src/test/" in norm:
            return True

        # Naming conventions
        if (
            filename.endswith("test.java")
            or filename.endswith("tests.java")
            or filename.endswith("testcase.java")
            or filename.endswith("test.cs")
            or filename.endswith("tests.cs")
            or filename.endswith("testcase.cs")
            or ".tests/" in norm
            or filename.startswith("test_")
            or filename.endswith("_test.py")
            or filename.endswith(".test.ts")
            or filename.endswith(".spec.ts")
            or filename.endswith(".test.js")
            or filename.endswith(".spec.js")
        ):
            return True

        return False

    @staticmethod
    def detect_project_framework_and_build_tool(file_paths: List[str]) -> Tuple[str, str, str]:
        """
        Inspects the list of file paths in the project to detect:
        Returns:
            Tuple of (primary_language, framework, build_tool)
        """
        norm_paths = [
            re.sub(
                r"\s*[•·]\s*(?:\d+\s+(?:problems?|errors?|warnings?)\s+in\s+this\s+file|contains\s+emphasized\s+items).*$",
                "",
                p.replace("\\", "/").lower(),
                flags=re.IGNORECASE,
            ).strip()
            for p in file_paths
        ]
        has_pom = any(p.endswith("pom.xml") for p in norm_paths)
        has_gradle = any(p.endswith("build.gradle") or p.endswith("build.gradle.kts") for p in norm_paths)
        has_java = any(p.endswith(".java") for p in norm_paths)
        has_csproj = any(p.endswith(".csproj") or p.endswith(".sln") for p in norm_paths)
        has_cs = any(p.endswith(".cs") for p in norm_paths)
        has_pyproject = any(p.endswith("pyproject.toml") or p.endswith("requirements.txt") or p.endswith("setup.py") for p in norm_paths)
        has_py = any(p.endswith(".py") for p in norm_paths)
        has_package_json = any(p.endswith("package.json") for p in norm_paths)
        has_tsconfig = any(p.endswith(("tsconfig.json", "tsconfig.app.json")) for p in norm_paths)
        has_react_files = any(p.endswith((".tsx", ".jsx")) or "vite.config" in p for p in norm_paths)
        has_ts = any(p.endswith((".ts", ".tsx")) for p in norm_paths)
        has_js = any(p.endswith((".js", ".jsx", ".mjs", ".cjs")) for p in norm_paths)
        has_html = any(p.endswith((".html", ".htm")) for p in norm_paths)
        has_css = any(p.endswith((".css", ".scss")) for p in norm_paths)
        has_sql = any(p.endswith(".sql") for p in norm_paths)
        has_go = any(p.endswith(("go.mod", ".go")) for p in norm_paths)
        has_cpp = any(p.endswith((".cpp", ".cc", ".cxx", ".hpp")) for p in norm_paths)
        has_c = any(p.endswith(".c") for p in norm_paths)

        # 1. Spring Boot Detection
        if (has_pom or has_gradle) and has_java:
            build_tool = "maven" if has_pom else "gradle"
            return "java", "spring-boot", build_tool

        # 1b. ASP.NET Core / .NET Detection
        if has_csproj or has_cs:
            is_aspnet = any(
                k in p
                for p in norm_paths
                for k in ("controller", "program.cs", "startup.cs", "appsettings.json", "wwwroot")
            )
            framework = "aspnet-core" if is_aspnet else "dotnet-console"
            return "csharp", framework, "dotnet"

        # 2. Python / FastAPI / Flask / Django
        if has_pyproject or has_py:
            return "python", "fastapi", "pip"

        # 3. Static HTML/CSS/JS Frontend Project (no Vite/React bundler)
        if has_html and (has_css or has_js or not (has_package_json or has_react_files)) and not has_react_files and not has_package_json:
            return "html", "html-css-js", "static"

        # 4. Node / React / Express / TypeScript / JS
        if has_package_json or has_react_files or has_ts or has_js:
            if has_package_json and not has_react_files and any(
                p.endswith(("server.js", "server.ts", "app.js")) for p in norm_paths
            ) and not has_html:
                return ("typescript" if has_ts else "javascript"), "node-express", "npm"
            if has_ts or (has_tsconfig and not has_js):
                return "typescript", "react", "npm"
            return "javascript", "react" if has_react_files else "node", "npm"

        # 5. SQL Project
        if has_sql and not (has_java or has_py or has_cpp or has_c):
            return "sql", "sql-project", "sql"

        # 6. Go / C++ / C
        if has_go:
            return "go", "go-module", "go"
        if has_cpp:
            return "cpp", "cpp-project", "g++"
        if has_c:
            return "c", "c-project", "gcc"

        # 7. Generic Java
        if has_java:
            return "java", "generic-java", "manual"

        return "generic", "generic", "unknown"

