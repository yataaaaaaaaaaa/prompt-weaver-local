"""Service container stored on app.state.services."""

from __future__ import annotations

from dataclasses import dataclass

from ..settings import AppPaths
from .aux_models import AuxModelCatalog, AuxModelFiles, AuxModelService
from .backend_settings import BackendSettingsStore
from .characters import CharacterStore
from .codex.images import ToolImageReader
from .codex.service import CodexRuntime, CodexService
from .downloads import DownloadManager
from .edit_models import AUX_MODEL_CATALOG
from .edits import AnnotatorFactory, AnnotatorPort, EditService
from .file_hashes import FileHashCache
from .file_verification import FileVerifier
from .generation import GenerationService, GeneratorFactory
from .http import HttpClientFactory
from .image_favorites import ImageFavoritesStore
from .image_library import ImageLibraryService
from .ip_adapters import IpAdapterService
from .legacy_state import LegacyStateService
from .local_models import LocalModelFiles
from .lora_index import LoraIndexService
from .model_catalog import ModelCatalogService
from .model_installs import ModelInstallService
from .model_providers import ImageProviderRegistry, ModelProviderRegistry
from .model_providers.civitai import CivitaiProvider
from .model_providers.civitai_images import CivitaiImageProvider
from .outputs import OutputRepository
from .persisted_stores import PersistedStoreRepository
from .stories import StoryStore
from .task_hub import TaskHub

FILE_HASH_CACHE_NAME = "file_hashes.json"


@dataclass
class AppServices:
    paths: AppPaths
    legacy: LegacyStateService
    outputs: OutputRepository
    stores: PersistedStoreRepository
    tasks: TaskHub
    generation: GenerationService
    settings: BackendSettingsStore
    downloads: DownloadManager
    verifier: FileVerifier
    loras: LoraIndexService
    catalog: ModelCatalogService
    installs: ModelInstallService
    images: ImageLibraryService
    characters: CharacterStore
    ip_adapters: IpAdapterService
    aux_models: AuxModelService
    edits: EditService
    stories: StoryStore
    codex: CodexService


def _default_annotator_factory() -> AnnotatorPort:
    # Lazy: the runtime's annotators import onnxruntime on their first detection.
    from .runtime_adapter import create_runtime_annotators

    return create_runtime_annotators()


def build_services(
    paths: AppPaths,
    generator_factory: GeneratorFactory,
    http_client_factory: HttpClientFactory,
    codex_runtime: CodexRuntime | None = None,
    annotator_factory: AnnotatorFactory | None = None,
    aux_catalog: AuxModelCatalog | None = None,
) -> AppServices:
    """Construct every service. Performs no filesystem or network IO (the lifespan calls paths.ensure_dirs()).
    `annotator_factory` (the picture annotators of the edits) and `aux_catalog` (the auxiliary model catalog, default
    AUX_MODEL_CATALOG) are injectable for tests and the e2e backend."""
    outputs = OutputRepository(paths)
    tasks = TaskHub()
    settings = BackendSettingsStore(paths.settings_file)
    civitai = CivitaiProvider(client_factory=http_client_factory, settings=settings)
    providers = ModelProviderRegistry([civitai])
    image_providers = ImageProviderRegistry([CivitaiImageProvider(api=civitai)])
    hashes = FileHashCache(paths.cache_dir / FILE_HASH_CACHE_NAME)
    local_files = LocalModelFiles(paths=paths, hashes=hashes)
    downloads = DownloadManager(tasks=tasks, client_factory=http_client_factory)
    verifier = FileVerifier(hashes=hashes, tasks=tasks)
    loras = LoraIndexService(paths=paths, settings=settings)
    catalog = ModelCatalogService(paths=paths, providers=providers, local_files=local_files, settings=settings, loras=loras)
    characters = CharacterStore(paths=paths, outputs=outputs, http_client_factory=http_client_factory)
    aux_files = AuxModelFiles(paths=paths, local_files=local_files, downloads=downloads, verifier=verifier)
    ip_adapters = IpAdapterService(paths=paths, local_files=local_files, downloads=downloads, files=aux_files)
    aux_models = AuxModelService(files=aux_files, catalog=aux_catalog or AUX_MODEL_CATALOG)
    stories = StoryStore(paths=paths, outputs=outputs)
    generation = GenerationService(
        paths=paths,
        outputs=outputs,
        tasks=tasks,
        generator_factory=generator_factory,
        characters=characters,
        ip_adapters=ip_adapters,
        stories=stories,
        lora_usage=loras,
    )
    return AppServices(
        paths=paths,
        legacy=LegacyStateService(paths),
        outputs=outputs,
        stores=PersistedStoreRepository(paths.stores_dir),
        tasks=tasks,
        generation=generation,
        settings=settings,
        downloads=downloads,
        verifier=verifier,
        loras=loras,
        catalog=catalog,
        installs=ModelInstallService(providers=providers, local_files=local_files, downloads=downloads),
        images=ImageLibraryService(
            model_providers=providers,
            image_providers=image_providers,
            catalog=catalog,
            favorites=ImageFavoritesStore(paths.image_favorites_file),
        ),
        characters=characters,
        ip_adapters=ip_adapters,
        aux_models=aux_models,
        edits=EditService(
            paths=paths,
            outputs=outputs,
            generation=generation,
            aux_models=aux_models,
            ip_adapters=ip_adapters,
            annotator_factory=annotator_factory or _default_annotator_factory,
        ),
        stories=stories,
        codex=CodexService(
            paths=paths,
            settings=settings,
            stories=stories,
            tasks=tasks,
            runtime=codex_runtime or CodexRuntime(),
            images=ToolImageReader(outputs=outputs, characters=characters),
        ),
    )
