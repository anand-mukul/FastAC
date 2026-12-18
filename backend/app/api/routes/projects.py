"""
FastAC — Phase 7 Project Intelligence Endpoints
Provides project import, multi-file indexing, architecture intelligence, planning, coordinated patches, and diagnostic repair.
"""

import hashlib
import os
import re
import secrets
from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.session import get_db
from app.models.enums import PatchStatus
from app.models.project import Project, ProjectDependency, ProjectFile, ProjectPatch, ProjectPatchFile, ProjectSymbol
from app.models.user import User
from app.schemas.project import (
    ApplyPatchRequest,
    DiagnoseRequest,
    DiagnoseResponse,
    EphemeralBlueprintRequest,
    EphemeralBlueprintResponse,
    EphemeralCompleteFileRequest,
    EphemeralCompleteFileResponse,
    EphemeralPlanStep,
    GeneratePatchRequest,
    PatchFileResponse,
    PatchResponse,
    PlanRequest,
    PlanResponse,
    ProjectFileResponse,
    ProjectResponse,
)
from app.ai.provider import AIProvider
from app.ai.openrouter_provider import is_free_openrouter_model
from app.core.security import (
    check_rate_limit_async,
    read_upload_bounded,
    resolve_rate_limit_client_id,
    sanitize_untrusted_text,
    verify_request_size,
    with_prompt_security_boundary,
    wrap_untrusted_prompt_data,
)
from app.core.logging import get_logger

logger = get_logger("fastac.projects")
from app.services.project_indexer.language_detector import LanguageDetector
from app.services.constraint_analyzer import ConstraintAnalyzer
from app.services.solution_generator import SolutionGeneratorService
from app.services.starter_fidelity import StarterFidelityEngine
from app.services.entitlement_service import (
    get_current_user,
    get_authorized_provider,
    require_feature_entitlement,
    enforce_daily_quota,
    verify_byok_entitlement,
    require_verified_email,
)
from app.services.analytics.event_collector import EventCollector
from app.services.project_agent.code_generator import CodeGenerator
from app.services.project_agent.patch_engine import PatchEngine, PatchValidationError
from app.services.project_agent.repair_workflow import RepairWorkflow
from app.services.project_agent.task_planner import TaskPlanner
from app.services.project_indexer.archive_importer import (
    ArchiveImporter,
    ArchiveImportError,
    MAX_COMPRESSED_BYTES,
)
from app.services.project_indexer.index_manager import IndexManager
from app.services.project_indexer.project_graph import ProjectGraph
from app.services.project_indexer.spring_boot_analyzer import SpringBootAnalyzer
from app.services.subscription_service import SubscriptionService


router = APIRouter(prefix="/projects", tags=["Project Intelligence"], dependencies=[Depends(require_verified_email)])


async def _get_user_project(db: AsyncSession, project_id: str, user_id: str) -> Project:
    """Helper to verify project existence and strict user ownership."""
    query = select(Project).where((Project.id == project_id) & (Project.user_id == user_id))
    result = await db.execute(query)
    project = result.scalars().first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found or unauthorized.")
    return project


@router.post("/import-zip", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def import_project_zip(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Imports a project from an uploaded ZIP archive with bomb, traversal, and secret protections.
    Automatically indexes symbols and constructs the dependency graph.
    """
    # 1. Check User Subscription Quota for Max Files
    sub = await SubscriptionService.get_active_subscription(db, user.id)
    plan_tier = sub.plan_id.upper() if (sub and hasattr(sub, "plan_id") and sub.plan_id) else "FREE"
    if (user.role or "").upper() == "ADMIN" or plan_tier == "PLAN_AUTOPILOT_PASS":
        max_files = 2000
    elif plan_tier in ("PLAN_CORE_PASS", "PRO"):
        max_files = 100
    else:
        max_files = 10

    zip_bytes = await read_upload_bounded(file, MAX_COMPRESSED_BYTES)
    try:
        files_data, meta = ArchiveImporter.import_zip_buffer(zip_bytes)
    except ArchiveImportError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    if len(files_data) > max_files:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "PROJECT_FILE_LIMIT_EXCEEDED",
                "message": f"Project contains {len(files_data)} files, but your {plan_tier.upper()} plan permits a maximum of {max_files} files.",
                "max_allowed": max_files,
                "current_count": len(files_data),
            },
        )

    # 2. Create Project Record
    project = Project(
        user_id=user.id,
        name=meta.get("name") or file.filename.replace(".zip", "") or "Imported Project",
        framework=meta.get("framework", "generic"),
        primary_language=meta.get("primary_language", "java"),
        build_tool=meta.get("build_tool"),
        total_file_count=len(files_data),
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)

    # 3. Index Files & Build Graph
    await IndexManager.index_project(db, project, files_data)

    await db.refresh(project)
    return project


@router.get("", response_model=List[ProjectResponse])
async def list_projects(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lists all projects owned by the authenticated user."""
    query = select(Project).where(Project.user_id == user.id).order_by(Project.created_at.desc())
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Retrieves project details and indexing status."""
    return await _get_user_project(db, project_id, user.id)


@router.delete("/{project_id}", status_code=status.HTTP_200_OK)
async def delete_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Deletes a project and all associated files, symbols, and patches."""
    project = await _get_user_project(db, project_id, user.id)
    await db.delete(project)
    await db.commit()
    return {"status": "success", "message": f"Project '{project.name}' deleted."}


@router.get("/{project_id}/tree", response_model=List[ProjectFileResponse])
async def get_project_tree(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns the list of indexed project files."""
    project = await _get_user_project(db, project_id, user.id)
    query = select(ProjectFile).where(ProjectFile.project_id == project.id).order_by(ProjectFile.file_path)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/{project_id}/graph")
async def get_project_graph(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns node and edge data for dependency graph visualization."""
    project = await _get_user_project(db, project_id, user.id)
    sym_res = await db.execute(select(ProjectSymbol).where(ProjectSymbol.project_id == project.id))
    symbols = [{"symbol_name": s.symbol_name, "symbol_type": s.symbol_type, "file_path": s.file_path, "package_name": s.package_name} for s in sym_res.scalars().all()]

    dep_res = await db.execute(select(ProjectDependency).where(ProjectDependency.project_id == project.id))
    dependencies = [{"source_symbol_name": d.source_symbol_name, "target_symbol_name": d.target_symbol_name, "relation_type": d.relation_type, "confidence": d.confidence} for d in dep_res.scalars().all()]

    graph = ProjectGraph(symbols, dependencies)
    return graph.to_graph_data()


@router.get("/{project_id}/architecture")
async def get_project_architecture(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns Spring Boot architectural breakdown (Controllers, Services, Repos, Entities, Endpoints, Anti-patterns)."""
    project = await _get_user_project(db, project_id, user.id)
    sym_res = await db.execute(select(ProjectSymbol).where(ProjectSymbol.project_id == project.id))
    symbols = [
        {
            "symbol_name": s.symbol_name,
            "symbol_type": s.symbol_type,
            "file_path": s.file_path,
            "annotations_json": s.annotations_json,
            "container_name": s.container_name,
            "return_type": s.return_type,
            "start_line": s.start_line,
        }
        for s in sym_res.scalars().all()
    ]

    dep_res = await db.execute(select(ProjectDependency).where(ProjectDependency.project_id == project.id))
    dependencies = [
        {"source_symbol_name": d.source_symbol_name, "target_symbol_name": d.target_symbol_name, "relation_type": d.relation_type}
        for d in dep_res.scalars().all()
    ]

    return SpringBootAnalyzer.analyze_components(symbols, dependencies)


@router.post("/{project_id}/plan", response_model=PlanResponse)
async def plan_task(
    project_id: str,
    payload: PlanRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Creates an ordered multi-file implementation plan for a user coding requirement."""
    project = await _get_user_project(db, project_id, user.id)

    files_res = await db.execute(select(ProjectFile).where(ProjectFile.project_id == project.id))
    files = [{"file_path": f.file_path, "content": f.content, "content_hash": f.content_hash, "language": f.language, "is_test": f.is_test} for f in files_res.scalars().all()]

    sym_res = await db.execute(select(ProjectSymbol).where(ProjectSymbol.project_id == project.id))
    symbols = [{"symbol_name": s.symbol_name, "symbol_type": s.symbol_type, "file_path": s.file_path, "start_line": s.start_line, "end_line": s.end_line} for s in sym_res.scalars().all()]

    dep_res = await db.execute(select(ProjectDependency).where(ProjectDependency.project_id == project.id))
    dependencies = [{"source_symbol_name": d.source_symbol_name, "target_symbol_name": d.target_symbol_name, "relation_type": d.relation_type} for d in dep_res.scalars().all()]

    plan = TaskPlanner.create_implementation_plan(
        task_description=payload.task_description,
        project_framework=project.framework,
        symbols=symbols,
        dependencies=dependencies,
        files=files,
    )
    return plan


@router.post(
    "/{project_id}/patches",
    response_model=PatchResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_feature_entitlement("project_intelligence")),
        Depends(enforce_daily_quota("project_intelligence")),
        Depends(verify_byok_entitlement),
    ],
)
async def generate_patches(
    project_id: str,
    payload: GeneratePatchRequest,
    request: Request,
    response: Response,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Synthesizes coordinated multi-file patch diffs based on the task description."""
    await check_rate_limit_async(resolve_rate_limit_client_id(request), user_id=user.id)
    project = await _get_user_project(db, project_id, user.id)

    files_res = await db.execute(select(ProjectFile).where(ProjectFile.project_id == project.id))
    files_by_path = {f.file_path: {"file_path": f.file_path, "content": f.content, "content_hash": f.content_hash} for f in files_res.scalars().all()}

    sym_res = await db.execute(select(ProjectSymbol).where(ProjectSymbol.project_id == project.id))
    symbols = [{"symbol_name": s.symbol_name, "symbol_type": s.symbol_type, "file_path": s.file_path, "start_line": s.start_line, "end_line": s.end_line} for s in sym_res.scalars().all()]

    dep_res = await db.execute(select(ProjectDependency).where(ProjectDependency.project_id == project.id))
    dependencies = [{"source_symbol_name": d.source_symbol_name, "target_symbol_name": d.target_symbol_name, "relation_type": d.relation_type} for d in dep_res.scalars().all()]

    plan = payload.plan or TaskPlanner.create_implementation_plan(
        task_description=payload.task_description,
        project_framework=project.framework,
        symbols=symbols,
        dependencies=dependencies,
        files=list(files_by_path.values()),
    )

    patch_files_data = await CodeGenerator.generate_patches_for_task_async(
        task_description=payload.task_description,
        plan=plan,
        files_by_path=files_by_path,
        provider=provider,
        db=db,
        user_id=user.id,
        request=request,
        response=response,
    )

    # Create Patch Record
    patch_record = ProjectPatch(
        project_id=project.id,
        user_id=user.id,
        task_description=payload.task_description,
        status=PatchStatus.PROPOSED.value,
        patch_summary=f"Coordinated patch across {len(patch_files_data)} files.",
    )
    db.add(patch_record)
    await db.flush()

    response_files = []
    for pf in patch_files_data:
        file_patch = ProjectPatchFile(
            patch_id=patch_record.id,
            file_path=pf["file_path"],
            operation=pf["operation"],
            original_hash=pf["original_hash"],
            diff_content=pf["diff_content"],
            new_content=pf["new_content"],
            status="pending",
            explanation=pf["explanation"],
        )
        db.add(file_patch)
        await db.flush()
        response_files.append(PatchFileResponse(
            id=file_patch.id,
            file_path=file_patch.file_path,
            operation=file_patch.operation,
            original_hash=file_patch.original_hash,
            diff_content=file_patch.diff_content,
            explanation=file_patch.explanation,
            status=file_patch.status,
        ))

    await db.commit()

    return PatchResponse(
        id=patch_record.id,
        project_id=project.id,
        task_description=patch_record.task_description,
        status=patch_record.status,
        patch_summary=patch_record.patch_summary,
        files=response_files,
    )


@router.post("/{project_id}/patches/{patch_id}/apply")
async def apply_patch(
    project_id: str,
    patch_id: str,
    payload: ApplyPatchRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Validates original file hashes, applies approved changes, and saves rollback snapshot.
    """
    project = await _get_user_project(db, project_id, user.id)

    p_res = await db.execute(select(ProjectPatch).where((ProjectPatch.id == patch_id) & (ProjectPatch.project_id == project.id)))
    patch = p_res.scalars().first()
    if not patch:
        raise HTTPException(status_code=404, detail="Patch not found.")

    pf_res = await db.execute(select(ProjectPatchFile).where(ProjectPatchFile.patch_id == patch.id))
    patch_files = pf_res.scalars().all()

    # Fetch corresponding ProjectFiles
    files_res = await db.execute(select(ProjectFile).where(ProjectFile.project_id == project.id))
    files_map = {f.file_path: f for f in files_res.scalars().all()}

    # Create rollback snapshot before modifying
    rollback_snapshot = PatchEngine.create_rollback_snapshot([
        {"file_path": f.file_path, "content": f.content, "content_hash": f.content_hash}
        for f in files_map.values()
    ])
    patch.rollback_data_json = rollback_snapshot

    applied_count = 0
    for pf in patch_files:
        if payload.approved_file_ids and pf.id not in payload.approved_file_ids:
            continue

        target_file = files_map.get(pf.file_path)
        if not target_file:
            continue

        try:
            new_content, new_hash = PatchEngine.apply_patch_to_content(
                current_content=target_file.content or "",
                expected_original_hash=pf.original_hash,
                new_content=pf.new_content or "",
                file_path=pf.file_path,
            )
            target_file.content = new_content
            target_file.content_hash = new_hash
            target_file.last_parsed_at = utc_now()
            pf.status = "applied"
            applied_count += 1
        except PatchValidationError as e:
            await db.rollback()
            raise HTTPException(status_code=409, detail=str(e))

    patch.status = PatchStatus.APPLIED.value
    await db.commit()

    return {"status": "success", "applied_files_count": applied_count, "patch_id": patch.id}


@router.post("/{project_id}/patches/{patch_id}/rollback")
async def rollback_patch(
    project_id: str,
    patch_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Reverts files modified by a patch to their pre-application contents."""
    project = await _get_user_project(db, project_id, user.id)

    p_res = await db.execute(select(ProjectPatch).where((ProjectPatch.id == patch_id) & (ProjectPatch.project_id == project.id)))
    patch = p_res.scalars().first()
    if not patch or not patch.rollback_data_json:
        raise HTTPException(status_code=400, detail="No rollback data available for this patch.")

    snapshot = PatchEngine.restore_rollback_snapshot(patch.rollback_data_json)
    files_res = await db.execute(select(ProjectFile).where(ProjectFile.project_id == project.id))
    files_map = {f.file_path: f for f in files_res.scalars().all()}

    reverted_count = 0
    for file_path, data in snapshot.items():
        if file_path in files_map:
            files_map[file_path].content = data["content"]
            files_map[file_path].content_hash = data["content_hash"]
            files_map[file_path].last_parsed_at = utc_now()
            reverted_count += 1

    patch.status = PatchStatus.ROLLED_BACK.value
    await db.commit()

    return {"status": "success", "reverted_files_count": reverted_count, "patch_id": patch.id}


@router.post(
    "/{project_id}/diagnose",
    response_model=DiagnoseResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_feature_entitlement("project_intelligence")),
        Depends(enforce_daily_quota("project_intelligence")),
        Depends(verify_byok_entitlement),
    ],
)
async def diagnose_and_fix(
    project_id: str,
    payload: DiagnoseRequest,
    request: Request,
    response: Response,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Parses build/compiler errors, locates relevant files, and synthesizes a minimal targeted fix.
    """
    await check_rate_limit_async(resolve_rate_limit_client_id(request), user_id=user.id)
    project = await _get_user_project(db, project_id, user.id)

    diagnostics = RepairWorkflow.parse_error_output(payload.error_output)
    if not diagnostics:
        return DiagnoseResponse(
            diagnostics=[],
            proposed_fix=None,
            status="NO_PARSED_ERRORS",
        )

    first_diag = diagnostics[0]
    target_path = first_diag.get("file_path")

    # Fetch file content
    query = select(ProjectFile).where((ProjectFile.project_id == project.id) & (ProjectFile.file_path.endswith(target_path.split("/")[-1])))
    result = await db.execute(query)
    target_file = result.scalars().first()

    proposed_fix = None
    if target_file and target_file.content:
        proposed_fix = await RepairWorkflow.generate_targeted_fix_async(
            diagnostic=first_diag,
            file_content=target_file.content,
            attempt_number=payload.attempt_number or 1,
            provider=provider,
            db=db,
            user_id=user.id,
            request=request,
            response=response,
        )

    return DiagnoseResponse(
        diagnostics=diagnostics,
        proposed_fix=proposed_fix,
        status="PROPOSED_FIX" if proposed_fix else "DIAGNOSED_NO_AUTO_FIX",
    )


# =========================================================================
# EPHEMERAL PROJECT CONTEXT & PROGRESSIVE FILE SOLVING (EPC-PFS) ENDPOINTS
# =========================================================================

@router.post("/ephemeral/clear-context")
async def clear_ephemeral_context(
    user: User = Depends(get_current_user),
):
    """
    Clears active ephemeral task context and working memory strictly for the authenticated user.
    """
    from app.services.upstash_service import UpstashRedisService
    await UpstashRedisService.clear_user_task_contexts(user.id)
    return {"success": True, "message": "User ephemeral context purged successfully."}


@router.post(
    "/ephemeral/blueprint",
    response_model=EphemeralBlueprintResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("project_intelligence")),
        Depends(verify_byok_entitlement),
    ],
)
async def generate_ephemeral_blueprint(
    payload: EphemeralBlueprintRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Stage 1: Architect Engine
    Deeply analyzes problem statement and workspace structure WITHOUT generating full code,
    producing a topologically ordered implementation plan, model contracts, and protected file rules.
    """
    await check_rate_limit_async(resolve_rate_limit_client_id(request), user_id=user.id)

    files = payload.workspace_files or payload.files or {}
    primary_lang, framework, build_tool = LanguageDetector.detect_project_framework_and_build_tool(list(files.keys()))
    if payload.selected_language and payload.selected_language.lower() not in ("text", "generic"):
        primary_lang = payload.selected_language.lower()

    from app.services.multifile_resolver import classify_workspace_files, sort_workspace_files_topologically

    sorted_files = sort_workspace_files_topologically(files)
    raw_steps = classify_workspace_files(
        files=files,
        problem_statement=payload.problem_statement or "",
        framework=framework,
        ordered_files=sorted_files,
    )
    plan_steps: List[EphemeralPlanStep] = [
        EphemeralPlanStep(
            step=s["step"],
            filename=s["filename"],
            action=s["action"],
            role=s["role"],
            reason=s["reason"],
        )
        for s in raw_steps
    ]

    project_hash = hashlib.sha256((payload.problem_title + "".join(sorted_files)).encode("utf-8")).hexdigest()[:12]

    await EventCollector.record_server_event(
        db=db,
        event_name="ephemeral_blueprint_created",
        user_id=user.id,
        feature_name="autopilot",
    )

    domain_risks = (
        [
            "Preserve constructor parameters and method signatures across callers.",
            "Do not put test framework annotations inside src/main application classes.",
            "Ensure null safety on lookups and filter streams.",
        ]
        if primary_lang == "java"
        else [
            "Match target schema column names, deterministic ORDER BY clauses, and query contracts.",
            "Keep cross-file imports, DOM selectors, and exported API symbols consistent across modules.",
        ]
    )

    return EphemeralBlueprintResponse(
        project_id=f"ephemeral_{project_hash}",
        framework=framework,
        primary_language=primary_lang,
        summary=f"{framework.capitalize()} application blueprint for '{payload.problem_title}' with {len(files)} files.",
        execution_plan=plan_steps,
        risks_and_constraints=domain_risks,
    )


def _resolve_canonical_java_package(
    fname: str,
    orig_code: str,
    expected_type_name: str,
    sibling_files: Optional[Dict[str, str]],
) -> str:
    """
    Universal JVM package resolution with strict provenance priority:
    1. Explicit filesystem source-root / reverse-DNS path (`src/main/java/...` or `com/...`).
    2. Explicit non-comment `package ...;` already declared in `orig_code`.
    3. Explicit sibling `import <pkg>.<ExpectedTypeName>;` matching target class.
    4. Common sibling root package + unambiguous subpackage layer directory fallback.
    """
    path_pkg = StarterFidelityEngine.infer_java_package_from_path(fname)
    if path_pkg:
        return path_pkg

    orig_pkg = StarterFidelityEngine.extract_java_package(orig_code)
    if orig_pkg:
        return orig_pkg

    if not sibling_files:
        return ""

    if expected_type_name:
        import_re = re.compile(
            rf"^\s*import\s+([A-Za-z_][A-Za-z0-9_.]*)\.{re.escape(expected_type_name)}\s*;",
            re.MULTILINE,
        )
        for sib_code in sibling_files.values():
            if not sib_code:
                continue
            stripped_sib = StarterFidelityEngine._strip_comments(sib_code, is_python=False)
            imp_m = import_re.search(stripped_sib)
            if imp_m:
                return imp_m.group(1)

    sibling_pkgs: List[str] = []
    for sib_path, sib_code in sibling_files.items():
        sib_pkg = (
            StarterFidelityEngine.infer_java_package_from_path(sib_path)
            or StarterFidelityEngine.extract_java_package(sib_code or "")
        )
        if sib_pkg:
            sibling_pkgs.append(sib_pkg)

    if not sibling_pkgs:
        return ""

    unique_pkgs = list(dict.fromkeys(sibling_pkgs))
    split_pkgs = [p.split(".") for p in unique_pkgs]
    root_pkg = ""
    if len(split_pkgs) >= 2:
        prefix: List[str] = []
        for segs in zip(*split_pkgs):
            if len(set(segs)) == 1:
                prefix.append(segs[0])
            else:
                break
        if len(prefix) >= 2:
            root_pkg = ".".join(prefix)

    if not root_pkg:
        first_parts = split_pkgs[0]
        layer_names = {
            "controller", "controllers", "service", "services", "repository", "repositories",
            "repo", "dao", "model", "models", "entity", "entities", "dto", "dtos", "config",
            "configs", "security", "exception", "exceptions", "filter", "filters", "util", "utils",
            "mapper", "mappers", "component", "components", "runner", "payload", "client",
        }
        if len(first_parts) >= 3 and first_parts[-1].lower() in layer_names:
            root_pkg = ".".join(first_parts[:-1])
        else:
            root_pkg = ".".join(first_parts[: min(3, len(first_parts))])

    norm_path = fname.replace("\\", "/").strip().lstrip("/")
    sub_dir = os.path.basename(os.path.dirname(norm_path)).strip()
    known_layer_dirs = {
        "controller", "controllers", "service", "services", "repository", "repositories",
        "repo", "dao", "model", "models", "entity", "entities", "dto", "dtos", "config",
        "configs", "security", "exception", "exceptions", "filter", "filters", "util", "utils",
        "mapper", "mappers", "component", "components", "runner", "payload", "client", "advice",
    }
    if (
        sub_dir
        and sub_dir.lower() in known_layer_dirs
        and re.match(r"^[a-z][a-z0-9_]*$", sub_dir)
        and sub_dir != root_pkg.split(".")[-1]
    ):
        return f"{root_pkg}.{sub_dir}"

    return root_pkg


@router.post(
    "/ephemeral/complete-file",
    response_model=EphemeralCompleteFileResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("project_intelligence")),
        Depends(enforce_daily_quota("generate")),
        Depends(verify_byok_entitlement),
    ],
)
async def complete_ephemeral_file(
    payload: EphemeralCompleteFileRequest,
    request: Request,
    response: Response,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Stage 2: Targeted File Worker
    Completes ONLY the requested single file using the shared architectural blueprint,
    global symbol manifest, and dependency-ranked sibling contracts without truncation loss.
    """
    await check_rate_limit_async(resolve_rate_limit_client_id(request), user_id=user.id)

    from app.services.multifile_resolver import (
        build_shared_project_memory_context,
        detect_same_scope_duplicate_types,
        sanitize_workspace_filename,
    )
    from app.services.project_indexer.secret_scanner import SecretScanner

    fname = sanitize_workspace_filename(payload.filename)
    orig_code, _ = SecretScanner.scan_and_redact(payload.file_content or "")
    ext_lang = LanguageDetector.detect_language(fname)
    file_lang = ext_lang if ext_lang not in ("text", "generic") else (payload.selected_language or "text")
    if file_lang == "text":
        file_lang = payload.selected_language or "java"

    redacted_context: Dict[str, str] = {}
    if payload.completed_files_context:
        for ctx_name, ctx_code in payload.completed_files_context.items():
            if not ctx_code:
                continue
            cleaned_ctx, _ = SecretScanner.scan_and_redact(ctx_code)
            redacted_context[ctx_name] = cleaned_ctx

    memory_context = build_shared_project_memory_context(
        target_filename=fname,
        completed_files_context=redacted_context,
        starter_code=orig_code,
        file_lang=file_lang,
        max_chars=40000,
        compact_threshold=6,
    )

    compact_raw_statement = ConstraintAnalyzer.compact_problem_statement(
        payload.problem_statement or "", max_chars=24000
    )
    safe_statement = sanitize_untrusted_text(compact_raw_statement, max_chars=24000)
    safe_title = sanitize_untrusted_text(payload.problem_title or "Project", max_chars=200)
    req_contract = ConstraintAnalyzer.extract_requirement_contract(
        title=safe_title,
        statement=compact_raw_statement,
        constraints=payload.constraints or "",
        input_format=payload.input_format or "",
        output_format=payload.output_format or "",
        examples=payload.examples,
        test_cases_context=payload.test_cases_context or "",
        archetype="BACKEND_OOP" if file_lang not in ConstraintAnalyzer.SQL_LANGUAGES else "SQL",
        language=file_lang,
    )

    # Universal Canonical Type & Package Inference (Zero hardcoding)
    fname_clean = os.path.basename(fname).strip()
    base_name, _ = os.path.splitext(fname_clean)
    expected_type_name = base_name

    normalized_path = fname.replace("\\", "/")

    # Generic Test File vs Main Entrypoint classification
    is_test_file = (
        fname_clean.lower().endswith(("test.java", "tests.java", "testcase.java"))
        or "src/test" in normalized_path
        or "/test/" in normalized_path
        or "/tests/" in normalized_path
    )
    is_main_entrypoint = (
        not is_test_file
        and (
            "@springbootapplication" in orig_code.lower()
            or (
                "public static void main" in orig_code
                and "implements commandlinerunner" not in orig_code.lower()
                and not bool(re.search(r"@(?:Component|Service|RestController|Controller|Repository)\b", orig_code))
            )
        )
    )

    canonical_pkg = ""
    if file_lang in ("java", "kotlin", "kt", "scala"):
        canonical_pkg = _resolve_canonical_java_package(
            fname=fname,
            orig_code=orig_code,
            expected_type_name=expected_type_name,
            sibling_files=payload.completed_files_context,
        )

    # C# namespace discovery from starter, sibling namespaces, or .csproj filename
    is_csharp_top_level_program = False
    if file_lang in ("csharp", "cs"):
        is_csharp_top_level_program = fname_clean.lower() in ("program.cs",) and (
            "webapplication.createbuilder" in orig_code.lower() or "namespace " not in orig_code.lower()
        )
        cs_orig_ns = re.search(r"^\s*namespace\s+([A-Za-z0-9_\.]+)\s*[;{]", orig_code, re.MULTILINE)
        if cs_orig_ns:
            canonical_pkg = cs_orig_ns.group(1)
        elif not is_csharp_top_level_program:
            cs_root_ns = None
            if payload.completed_files_context:
                for sib_path, sib_code in payload.completed_files_context.items():
                    sib_ns = re.search(r"^\s*namespace\s+([A-Za-z0-9_\.]+)\s*[;{]", sib_code or "", re.MULTILINE)
                    if sib_ns:
                        cs_root_ns = sib_ns.group(1).split(".")[0]
                        break
                    if sib_path.lower().endswith(".csproj"):
                        cs_root_ns = os.path.splitext(os.path.basename(sib_path))[0]
            rel_dir = os.path.dirname(normalized_path.lstrip("/"))
            # Strip common workspace prefix if present (e.g. demo/Controllers -> Controllers)
            dir_parts = [p for p in rel_dir.split("/") if p and p.lower() not in ("~", "workspace", "src")]
            if cs_root_ns:
                if dir_parts and dir_parts[0].lower() != cs_root_ns.lower():
                    canonical_pkg = ".".join([cs_root_ns] + dir_parts)
                elif dir_parts:
                    canonical_pkg = ".".join(dir_parts)
                else:
                    canonical_pkg = cs_root_ns

    # Generic Test File Check extension for C#
    is_test_file = is_test_file or fname_clean.lower().endswith(("test.cs", "tests.cs", "testcase.cs")) or ".tests/" in normalized_path.lower()

    # Detect platform starter corruption (only applies to Java compilation units per JLS §7.6)
    test_class_match = re.search(r"\b(?:public\s+)?class\s+([A-Za-z0-9_]*Test[A-Za-z0-9_]*)\b", orig_code)
    mismatch_directive = ""
    if file_lang == "java":
        if is_test_file and test_class_match:
            expected_type_name = test_class_match.group(1)
        else:
            declared_public_types = re.findall(r"\bpublic\s+(?:class|interface|record|enum)\s+([A-Za-z0-9_]+)\b", orig_code)
            mismatched_types = [t for t in declared_public_types if t != expected_type_name]
            if mismatched_types:
                mismatch_directive = (
                    f"   - PLATFORM STARTER CODE RECOVERY: The existing file mistakenly declares '{', '.join(mismatched_types)}'.\n"
                    f"     By strict language specification (JLS §7.6), '{fname_clean}' MUST declare 'public class {expected_type_name}'.\n"
                    f"     You MUST completely overwrite and discard the misplaced '{', '.join(mismatched_types)}' stubs.\n"
                    f"     Implement ONLY the canonical '{expected_type_name}' fulfilling its architectural role.\n"
                )

    # Universal Starter Code TODO Extractor
    todo_matches = re.findall(r"(?:/{2,3}|#)\s*TODO\s*([0-9\(\)\w\s\:\-\_\.\,\'\"\<\>\/]+)", orig_code, re.IGNORECASE)
    todo_directive = ""
    if todo_matches:
        todo_list_text = "\n".join([f"      [{idx+1}] {td.strip()}" for idx, td in enumerate(todo_matches)])
        todo_directive = (
            f"\n   - STARTER CODE TODO CHECKLIST:\n"
            f"     The starter code in '{fname_clean}' contains the following TODO items:\n"
            f"{todo_list_text}\n"
            f"     CRITICAL PRECEDENCE RULE FOR TODOS:\n"
            f"     - Fulfill the algorithmic and logic requirements requested by these TODO items.\n"
            f"     - HOWEVER, if any TODO item or in-code comment conflicts with instructions in the PROBLEM STATEMENT (for example, if a TODO tells you to replace field injection with constructor injection, but the Problem Statement instructs to use @Autowired on the field, or vice versa), the PROBLEM STATEMENT ALWAYS PREVAILS.\n"
            f"     - You MUST adhere strictly to the PROBLEM STATEMENT specifications and IGNORE any contradictory in-code TODO instruction!\n"
        )

    # Universal Starter Code Blank & Stub Extractor (e.g. _______ in CodeChef/HackerRank)
    blank_stubs = re.findall(r"(?:[a-zA-Z0-9_\.]+\s*\.\s*)?_{3,}(?:\([^\)]*\))?", orig_code)
    stub_directive = ""
    if blank_stubs:
        stub_directive = (
            f"\n   - MANDATORY BLANK & STUB COMPLETION:\n"
            f"     The starter code in '{fname_clean}' contains fill-in-the-blank stubs ('_______').\n"
            f"     You MUST replace every single '_______' with the exact required method call or expression\n"
            f"     (e.g. repository queries, bean invocations, or domain expressions)\n"
            f"     matching problem requirements. NEVER leave '_______' in the final code!\n"
        )

    # Universal Compiler & Framework Directives
    if file_lang == "java":
        is_in_main_src = ("src/main" in normalized_path or "src/test" not in normalized_path) and not is_test_file

        extra_java_rules = ""
        if is_test_file:
            extra_java_rules += (
                f"   - TEST SUITE COMPLETION DIRECTIVE:\n"
                f"     This file is an automated test suite containing @Test methods and Spring Boot test configuration.\n"
                f"     You MUST retain the existing test class ('{expected_type_name}'), all @Test annotations, @SpringBootTest / @AutoConfigureMockMvc / @WebMvcTest annotations, MockMvc fields, and all org.junit / org.springframework.test imports.\n"
                f"     You MUST implement and complete every single @Test method fulfilling all test TODO expectations using mockMvc.perform(...) and andExpect assertions.\n"
            )
        elif is_in_main_src:
            extra_java_rules += (
                f"   - PRODUCTION CODE RULE: '{fname_clean}' resides in main source. It MUST NEVER contain @Test, MockMvc, or test annotations!\n"
            )

        if is_main_entrypoint:
            extra_java_rules += (
                f"   - APPLICATION BOOTSTRAP ({expected_type_name}):\n"
                f"     This is the primary application bootstrap class (@SpringBootApplication).\n"
                f"     It must ONLY contain the main() method calling SpringApplication.run({expected_type_name}.class, args).\n"
                f"     DO NOT add @Test methods, mockMvc calls, REST endpoints, or test assertions to this entrypoint!\n"
            )

        # Dependency Injection & Constructor Directives (Universal: strictly follows problem statement)
        if not is_test_file:
            extra_java_rules += (
                f"   - DEPENDENCY INJECTION & CONSTRUCTOR ARCHITECTURE (UNIVERSAL):\n"
                f"     1. ABSOLUTE PRECEDENCE OVER IN-CODE COMMENTS: Even if a starter code comment or TODO says to use constructor injection (or vice-versa), you MUST follow what the PROBLEM STATEMENT specifies. Automated evaluators grade against the problem statement!\n"
                f"     2. INJECTION STYLE FIDELITY:\n"
                f"        - Field-Level Injection: When the problem statement specifies field-level injection (e.g. using @Autowired or framework injection annotations on member fields), place the annotation directly on the field and do NOT generate manual constructors. Disregard any starter code TODO telling you to replace field injection with constructor injection.\n"
                f"        - Constructor Injection: When the problem statement specifies constructor injection or passing dependencies via constructors, implement constructor injection.\n"
                f"        - Default / Unspecified: If the problem statement does not specify an injection preference, preserve the existing pattern in the starter code.\n"
                f"        - NEVER mix both field injection and constructor injection for the same dependency.\n"
            )

        if "commandlinerunner" in orig_code.lower() or "runner" in fname_clean.lower():
            extra_java_rules += (
                "   - RUNNER CONSOLE OUTPUT FIDELITY:\n"
                "     When implementing CommandLineRunner run() methods, ensure console print headings and formats match problem requirements and TODO items exactly.\n"
            )

        pkg_rule = (
            f"   - Package declaration MUST be 'package {canonical_pkg};'. Keep it exact and NEVER omit or truncate subpackages.\n"
            if canonical_pkg
            else "   - Preserve any existing `package ...;` declaration from starter code or problem specification; only omit `package` for top-level default-package standalone files.\n"
        )
        compiler_rules = (
            f"2. CANONICAL JAVA LAW (JLS §7.6) FOR '{fname_clean}':\n"
            f"   - In Java, a public class MUST match its filename. '{fname_clean}' MUST declare 'public class {expected_type_name}' (or interface/record/enum).\n"
            f"{pkg_rule}"
            f"{mismatch_directive}"
            f"{extra_java_rules}"
            f"{todo_directive}"
            f"{stub_directive}"
        )
    elif file_lang in ["csharp", "cs"]:
        if is_csharp_top_level_program:
            compiler_rules = (
                f"2. CANONICAL ASP.NET CORE ENTRYPOINT RULE FOR '{fname_clean}':\n"
                f"   - Preserve top-level ASP.NET Core minimal hosting statements (`WebApplication.CreateBuilder`, `AddControllers()`, `UseSwagger()`, `MapControllers()`).\n"
                f"   - Preserve existing registrations (such as `builder.Services.AddSingleton<TicketService>();`) and register newly implemented services/interfaces in DI cleanly (`AddSingleton` or `AddScoped`).\n"
                f"{todo_directive}"
            )
        else:
            ns_rule = (
                f"   - Primary type '{expected_type_name}' MUST be declared inside namespace '{canonical_pkg}'.\n"
                if canonical_pkg
                else f"   - Match the project's existing C# namespace and declare public type '{expected_type_name}'.\n"
            )
            compiler_rules = (
                f"2. CANONICAL C# / ASP.NET CORE LAW FOR '{fname_clean}':\n"
                f"{ns_rule}"
                f"   - Use idiomatic C# / .NET 8 conventions (`[ApiController]`, `[Route]`, constructor DI for `I*Service`, matching shared Models/DTOs exactly).\n"
                f"{todo_directive}"
            )
    else:
        compiler_rules = (
            f"2. COMPONENT ARCHITECTURE FOR '{fname_clean}':\n"
            f"   - Implement the complete component '{expected_type_name}' fulfilling all exports, types, and logic required by the problem statement and shared project context.\n"
            f"{todo_directive}"
        )

    fidelity_directives = StarterFidelityEngine.build_fidelity_prompt_directives(
        orig_code,
        language=file_lang,
        filename=fname_clean,
        problem_text=safe_statement,
    )

    prompt_nonce = secrets.token_hex(4)
    wrapped_statement = wrap_untrusted_prompt_data(
        "PROBLEM STATEMENT", compact_raw_statement, max_chars=24000, nonce=prompt_nonce
    )
    wrapped_orig = wrap_untrusted_prompt_data(
        "EXISTING_FILE", orig_code, max_chars=12000, nonce=prompt_nonce
    )
    safe_fname = sanitize_untrusted_text(fname, max_chars=200)

    file_prompt = (
        f"You are a Principal Software Engineer implementing a production component.\n\n"
        f"TASK: Complete ONLY the single project file '{safe_fname}'.\n\n"
        f"{req_contract['prompt_block']}\n\n"
        f"PROBLEM / FEATURE REQUIREMENTS:\n{safe_title}\n{wrapped_statement}\n\n"
        f"SHARED PROJECT CONTEXT (ALREADY RESOLVED FILES & TEST EXPECTATIONS):\n{memory_context or 'None'}\n\n"
        f"EXISTING STARTER CODE IN '{safe_fname}':\n"
        f"```{file_lang}\n{wrapped_orig}\n```\n\n"
        f"CRITICAL ENGINEERING RULES FOR '{safe_fname}':\n"
        f"1. HIGHEST MANDATE — PROBLEM STATEMENT & TEST CASES ARE AUTHORITATIVE: Always give 100% priority to every functional demand, endpoint route, HTTP status code, JSON key, auth/role check, validation error, and test expectation in the PROBLEM STATEMENT and TEST EXPECTATIONS. If any in-code TODO or default framework habit conflicts with the problem statement or tests (e.g. returning 204 instead of 200 on DELETE, or DI annotations), the PROBLEM STATEMENT & TESTS ALWAYS WIN.\n"
        f"2. Fulfill all requirements, missing methods, edge cases, and valid TODO items in '{safe_fname}'.\n"
        f"3. SYMBOL & NAMESPACE INTEGRITY (NO DUPLICATE DECLARATIONS): NEVER redeclare or copy any class, interface, record, enum, struct, or DTO already listed under GLOBAL PROJECT SYMBOL & NAMESPACE INDEX in SHARED PROJECT CONTEXT — import/reference existing symbols from their package or namespace.\n"
        f"{compiler_rules}"
        f"{fidelity_directives}\n"
        f"4. PRESERVE ANNOTATIONS & EXPORTS: Retain existing decorators/annotations, imports, DOM IDs/classes, or schema symbols cleanly.\n"
        f"5. PRE-OUTPUT VERIFICATION: Before answering, mentally verify every method/endpoint/status code/role/response body in '{safe_fname}' against MANDATORY QUESTION DEMANDS and TEST EXPECTATIONS.\n"
        f"6. ABSOLUTE MANDATE - COMPLETE FILE OUTPUT: Return the COMPLETE ready-to-execute file for '{safe_fname}'. NEVER return only a partial diff or truncated snippet.\n"
        f"7. Return ONLY the complete source code inside ```{file_lang} ``` with zero conversational text."
    )

    system_prompt = with_prompt_security_boundary(
        "You are a Principal Software Engineer implementing a production component.\n"
        "AUTHORITY HIERARCHY (PROBLEM STATEMENT > IN-CODE COMMENTS):\n"
        "1. The PROBLEM STATEMENT is the absolute authoritative technical specification. Always implement what the problem statement requires.\n"
        "2. If any starter code comment, javadoc, or TODO contradicts the problem statement (e.g. a TODO tells you to replace field injection with constructor injection, but the problem statement instructs @Autowired field injection), YOU MUST OBEY THE PROBLEM STATEMENT AND DISREGARD THE CONFLICTING TODO.\n"
        "3. Output pure, production-grade, compilable source code."
    )

    try:
        from app.services.ai_gateway.gateway import AIGateway

        res = await AIGateway.execute_text(
            prompt=file_prompt,
            system_prompt=system_prompt,
            primary_provider=provider,
            is_free_tier=is_free_openrouter_model(getattr(provider, "model_name", None)),
            user_id=user.id,
            request=request,
            response=response,
            db=db,
            feature_name="autopilot",
            event_name="ephemeral_file_completed",
        )
        extracted = SolutionGeneratorService._extract_code(res)
        code = extracted if (extracted and len(extracted.strip()) > 20) else orig_code
    except Exception as err:
        logger.warning(f"Error completing ephemeral file '{fname}': {err}. Retaining original.")
        code = orig_code

    def _post_process_generated_code(raw_candidate: str) -> str:
        c = raw_candidate
        if file_lang == "java":
            has_any_type_decl = bool(re.search(r"\b(class|interface|record|enum)\s+[A-Za-z0-9_]+\b", c))
            if not has_any_type_decl:
                logger.warning(f"LLM generated methods without class declaration for {fname}. Stitching into class structure.")
                all_imports = set(re.findall(r"import\s+[^;]+;", orig_code + "\n" + c))
                imports_block = "\n".join(sorted(all_imports))

                class_header_match = re.search(
                    r"((?:@\w+(?:\([^\)]*\))?\s*)*(?:public|protected)?\s*(?:class|interface|record|enum)\s+[^{]+)\{",
                    orig_code,
                )
                if class_header_match:
                    class_header = class_header_match.group(1).strip()
                else:
                    annotation_block = ""
                    if "@service" in orig_code.lower() or "service" in expected_type_name.lower():
                        annotation_block = "@Service\n"
                    elif "@restcontroller" in orig_code.lower() or "controller" in expected_type_name.lower():
                        annotation_block = "@RestController\n"
                    elif "@component" in orig_code.lower() or "app" in expected_type_name.lower():
                        annotation_block = "@Component\n"
                    class_header = f"{annotation_block}public class {expected_type_name}"

                fields = StarterFidelityEngine.extract_member_fields(orig_code)
                field_lines = "\n    ".join([f["declaration"] for f in fields]) if fields else ""
                if field_lines:
                    field_lines = "\n    " + field_lines + "\n"

                pkg_header = f"package {canonical_pkg};\n\n" if canonical_pkg else ""
                c = (
                    f"{pkg_header}"
                    f"{imports_block}\n\n"
                    f"{class_header} {{\n"
                    f"{field_lines}"
                    f"    {c.strip()}\n"
                    f"}}\n"
                )
            else:
                if not is_test_file and ("src/main" in normalized_path or "src/test" not in normalized_path):
                    c = re.sub(r"import\s+(?:org\.junit|org\.springframework\.boot\.test|org\.springframework\.test)[^;]+;\n?", "", c)
                    c = re.sub(r"@(?:SpringBootTest|WebMvcTest|AutoConfigureMockMvc)\b[^\n]*\n?", "", c)
                    c = StarterFidelityEngine.strip_test_methods(c)

                c = re.sub(
                    r"(@Autowired\s*\n?\s*private)\s+final\s+([A-Za-z0-9_<>]+)\s+([A-Za-z0-9_]+);",
                    r"\1 \2 \3;",
                    c,
                )

        return StarterFidelityEngine.enforce_harness_fidelity(
            c,
            orig_code,
            language=file_lang,
            target_filename=fname if not is_test_file else None,
            expected_package=canonical_pkg or None,
            allow_override_existing_package=not is_test_file,
        )

    code = _post_process_generated_code(code)

    from app.services.verification_harness import VerificationHarness

    target_scope = f"{'ns' if file_lang in ('csharp', 'cs') else 'pkg'}:{canonical_pkg}" if canonical_pkg else ""
    ast_issues = VerificationHarness.verify_ast_syntax(code, file_lang, filename=fname_clean, starter_code=orig_code)
    ast_issues.extend(
        VerificationHarness.verify_explicit_http_contracts(
            code,
            filename=fname_clean,
            language=file_lang,
            problem_text=compact_raw_statement,
            test_cases_context=payload.test_cases_context or "",
        )
    )
    collision_issues = detect_same_scope_duplicate_types(code, fname, target_scope, file_lang, redacted_context)

    if (ast_issues or collision_issues) and getattr(provider, "provider_name", "") != "mock":
        repair_notes: List[str] = []
        if ast_issues:
            repair_notes.append("AST/Syntax issues detected:\n- " + "\n- ".join(ast_issues[:4]))
        if collision_issues:
            repair_notes.append(
                "Duplicate type declarations in same namespace/package (MUST REMOVE these duplicate types and reference the existing sibling definitions):\n- "
                + "\n- ".join(f"`{sym}` is already declared in `{owner}`" for sym, owner in collision_issues[:8])
            )
        logger.warning(
            "Ephemeral file '%s' failed pre-return checks (ast=%d, collisions=%d); running bounded repair.",
            fname,
            len(ast_issues),
            len(collision_issues),
        )
        try:
            from app.services.ai_gateway.gateway import AIGateway

            repair_nonce = secrets.token_hex(4)
            wrapped_broken = wrap_untrusted_prompt_data("CURRENT_CODE", code, max_chars=24000, nonce=repair_nonce)
            repair_prompt = (
                f"Repair ONLY the reported syntax / duplicate-symbol errors in '{safe_fname}' ({file_lang}).\n\n"
                f"ISSUES TO FIX:\n" + "\n\n".join(repair_notes) + "\n\n"
                f"RELEVANT SHARED PROJECT CONTEXT:\n{memory_context[:18000] or 'None'}\n\n"
                f"CURRENT FILE CODE TO FIX:\n```{file_lang}\n{wrapped_broken}\n```\n\n"
                f"REQUIREMENTS:\n"
                f"1. Fix every syntax error while preserving all implemented business logic and problem requirements.\n"
                f"2. Remove any duplicate class/interface/record/enum definitions already owned by sibling files listed above, and keep proper imports/usings.\n"
                f"3. Return ONLY the complete repaired file inside ```{file_lang} ```."
            )
            repair_raw = await AIGateway.execute_text(
                prompt=repair_prompt,
                system_prompt=with_prompt_security_boundary(
                    "You are a Principal Compiler & Software Engineer. Fix syntax and duplicate symbol errors while preserving full functionality."
                ),
                primary_provider=provider,
                is_free_tier=is_free_openrouter_model(getattr(provider, "model_name", None)),
                user_id=user.id,
                request=request,
                response=response,
                db=db,
                feature_name="autopilot",
                event_name="ephemeral_file_repaired",
            )
            repaired_extracted = SolutionGeneratorService._extract_code(repair_raw)
            if repaired_extracted and len(repaired_extracted.strip()) > 20:
                repaired_candidate = _post_process_generated_code(repaired_extracted)
                new_ast = VerificationHarness.verify_ast_syntax(
                    repaired_candidate, file_lang, filename=fname_clean, starter_code=orig_code
                )
                new_ast.extend(
                    VerificationHarness.verify_explicit_http_contracts(
                        repaired_candidate,
                        filename=fname_clean,
                        language=file_lang,
                        problem_text=compact_raw_statement,
                        test_cases_context=payload.test_cases_context or "",
                    )
                )
                new_collisions = detect_same_scope_duplicate_types(
                    repaired_candidate, fname, target_scope, file_lang, redacted_context
                )
                if len(new_ast) + len(new_collisions) < len(ast_issues) + len(collision_issues):
                    code = repaired_candidate
                    ast_issues = new_ast
                    collision_issues = new_collisions
        except Exception as repair_err:
            logger.warning("Bounded self-repair failed non-fatally for '%s': %s", fname, repair_err)

    if ast_issues or collision_issues:
        logger.warning(
            "Ephemeral file '%s' remaining issues after checks: ast=%s collisions=%s",
            fname,
            ast_issues[:2],
            collision_issues[:3],
        )

    await EventCollector.record_server_event(
        db=db,
        event_name="ephemeral_file_completed",
        user_id=user.id,
        feature_name="autopilot",
        model_identifier=getattr(provider, "model_name", None),
    )

    return EphemeralCompleteFileResponse(
        filename=fname,
        code=code,
        explanation=f"Completed {fname} matching project requirements.",
    )


@router.delete(
    "/ephemeral/{project_id}",
    tags=["Multi-File Ephemeral Projects"],
)
async def delete_ephemeral_project(
    project_id: str,
    user: User = Depends(get_current_user),
):
    """
    Terminates and purges the user's ephemeral multi-file session context after completion.
    """
    from app.services.upstash_service import UpstashRedisService
    task_state = await UpstashRedisService.get_task_state(project_id)
    if task_state and task_state.get("user_id") != user.id and (user.role or "").upper() != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unauthorized access to ephemeral project context.",
        )
    if task_state:
        await UpstashRedisService.purge_task(project_id)
    logger.info("Ephemeral project session %s terminated and memory released for %s", project_id, user.email)
    return {"success": True, "project_id": project_id, "message": "Memory context purged."}


