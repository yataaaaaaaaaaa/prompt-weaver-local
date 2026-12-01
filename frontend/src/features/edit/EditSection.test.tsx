import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { useEditStore } from '../../stores/editStore';
import { useLibraryStore } from '../../stores/libraryStore';
import { useNavigationStore } from '../../stores/navigationStore';
import { useOutputsStore } from '../../stores/outputsStore';
import { useTasksStore } from '../../stores/tasksStore';
import { auxFile, auxModel, auxStatus, EDIT_MODEL, editNeed, editRequirements, editSource, poseDetection } from '../../test/editData';
import { downloadEvent } from '../../test/modelLibraryData';
import { renderWithProviders } from '../../test/render';
import { EDIT_LABELS, jointName, versionName } from './editLabels';
import { EditSection } from './EditSection';

beforeEach(() => {
	// jsdom has no layout: the canvas frame measures 800 x 600.
	vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON: () => ({}) } as DOMRect);
	useNavigationStore.setState({ section: 'edit', visited: { create: true, edit: true } });
	useLibraryStore.setState({ models: [EDIT_MODEL], loras: [], selectedModelId: EDIT_MODEL.id, selectedLoras: [] });
	vi.spyOn(api, 'auxModelStatus').mockResolvedValue(auxStatus());
});

/** Opens the source in the edit store (the real actions over spied API calls). */
async function openSource(requirements = editRequirements()) {
	useOutputsStore.setState({ readRecord: vi.fn(async () => editSource()) });
	vi.spyOn(api, 'editHistory').mockResolvedValue({ root_output_id: '0000000004', versions: [{ output_id: '0000000004', source_output_id: null, operation: null }] });
	vi.spyOn(api, 'editRequirements').mockResolvedValue(requirements);
	await act(async () => {
		await useEditStore.getState().open('0000000004', { kind: 'create' });
	});
}

const settings = () => screen.getByRole('complementary', { name: EDIT_LABELS.settings });
const tools = () => screen.getByRole('toolbar', { name: EDIT_LABELS.tools });

describe('EditSection', () => {
	it('says how to open a picture, and edits the current output in one click', async () => {
		useOutputsStore.setState({ currentId: '0000000004' });
		const open = vi.fn(async () => true);
		useEditStore.setState({ open });
		const { user } = renderWithProviders(<EditSection />);

		expect(screen.getByRole('heading', { level: 1, name: 'Edit' })).toBeInTheDocument();
		expect(screen.getByText('Edit a picture')).toBeInTheDocument();
		// No tools and no settings without a picture.
		expect(screen.queryByRole('toolbar', { name: EDIT_LABELS.tools })).toBeNull();
		expect(screen.queryByRole('complementary', { name: EDIT_LABELS.settings })).toBeNull();
		await user.click(screen.getByRole('button', { name: 'Edit the current output (#0000000004)' }));
		expect(open).toHaveBeenCalledWith('0000000004', { kind: 'create' });
		await user.click(screen.getByRole('button', { name: 'Go to Create' }));
		expect(useNavigationStore.getState().section).toBe('create');
	});

	it('shows the picture, the tools, the canvas tools, the versions and the settings of a session', async () => {
		await openSource();
		const { user } = renderWithProviders(<EditSection />);

		expect(within(tools()).getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
			'Outpaint',
			'Inpaint',
			'Expression',
			'Pose',
			'Angle',
			'Variation',
			'Upscale',
		]);
		expect(within(tools()).getByRole('radio', { name: 'Outpaint' })).toBeChecked();
		expect(screen.getByRole('application', { name: EDIT_LABELS.canvas })).toBeInTheDocument();
		expect(screen.getByRole('toolbar', { name: EDIT_LABELS.canvasControls })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: versionName('0000000004') })).toHaveAttribute('aria-current', 'true');
		expect(within(settings()).getByRole('heading', { level: 2, name: 'Outpaint' })).toBeInTheDocument();
		expect(within(settings()).getByRole('textbox', { name: EDIT_LABELS.prompt })).toHaveValue('1girl, smile, full body, park');
		expect(within(settings()).getByRole('button', { name: EDIT_LABELS.generate })).toBeEnabled();
		expect(screen.getByText('#0000000004')).toBeInTheDocument();

		await user.click(within(tools()).getByRole('radio', { name: 'Inpaint' }));
		expect(useEditStore.getState().tool).toBe('inpaint');
		expect(within(settings()).getByRole('button', { name: EDIT_LABELS.generate })).toBeDisabled();
		expect(within(settings()).getByText('Paint the area to repaint.')).toBeInTheDocument();
		// The brush tools of the canvas.
		const canvasTools = screen.getByRole('toolbar', { name: EDIT_LABELS.canvasControls });
		await user.click(within(canvasTools).getByRole('radio', { name: EDIT_LABELS.eraser }));
		expect(useEditStore.getState().brush.erase).toBe(true);
	});

	it('rewrites the prompt with an expression preset', async () => {
		await openSource();
		useEditStore.getState().setTool('expression');
		const { user } = renderWithProviders(<EditSection />);

		await user.click(within(settings()).getByRole('button', { name: 'Laughing' }));
		expect(within(settings()).getByRole('button', { name: 'Laughing' })).toHaveAttribute('aria-pressed', 'true');
		expect(within(settings()).getByRole('textbox', { name: EDIT_LABELS.prompt })).toHaveValue('1girl, laughing, open mouth, park');
	});

	it('says what an operation uses and installs it on request', async () => {
		const need = editNeed({ aux_model_id: 'controlnet-openpose-sdxl', label: 'ControlNet OpenPose (SDXL)', purpose: 'pose_control', required: true, download_bytes: 2502139104 });
		await openSource(editRequirements({ pose: [need] }));
		useEditStore.getState().setTool('pose');
		const installNeed = vi.fn(async () => undefined);
		useEditStore.setState({ installNeed });
		const { user } = renderWithProviders(<EditSection />);

		const item = within(settings()).getByText('ControlNet OpenPose (SDXL): not installed').closest('li')!;
		await user.click(within(item).getByRole('button', { name: 'Install (2.3 GB)' }));
		expect(installNeed).toHaveBeenCalledWith('controlnet-openpose-sdxl');
		expect(within(settings()).getByRole('button', { name: EDIT_LABELS.generate })).toBeDisabled();
	});

	it('shows a model found on disk as verifying, with the progress of its check and nothing to install', async () => {
		const need = editNeed({ aux_model_id: 'controlnet-openpose-sdxl', label: 'ControlNet OpenPose (SDXL)', purpose: 'pose_control', required: true, verifying: true, download_bytes: 0 });
		const file = auxFile({ id: 'controlnet-openpose-sdxl-xinsir', task_id: 'verify-1', verifying_path: 'D:/models/controlnet/xl/pose.safetensors' });
		vi.spyOn(api, 'auxModelStatus').mockResolvedValue(auxStatus([auxModel({ id: 'controlnet-openpose-sdxl', label: 'ControlNet OpenPose (SDXL)', files: [file] })]));
		await openSource(editRequirements({ pose: [need] }));
		useEditStore.getState().setTool('pose');
		useTasksStore.getState().applyEvent(downloadEvent('verify-1', { stage: 'verifying', title: 'ControlNet pose.safetensors', current: 1_000_000_000, total: 5_004_167_829 }));
		renderWithProviders(<EditSection />);

		const item = (await within(settings()).findByText('ControlNet OpenPose (SDXL): found on disk, verifying')).closest('li')!;
		expect(await within(item).findByRole('progressbar', { name: 'Verifying ControlNet OpenPose (SDXL)' })).toBeInTheDocument();
		expect(within(item).getByText(/^Checked /)).toBeInTheDocument();
		expect(within(item).queryByRole('button', { name: /Install/ })).not.toBeInTheDocument();
	});

	it('shows the skeleton joints, which move with the arrow keys', async () => {
		await openSource(editRequirements({ pose: [editNeed({ purpose: 'pose_estimator', aux_model_id: 'pose-estimator-dwpose', ready: true, reason: null })] }));
		vi.spyOn(api, 'detectPose').mockResolvedValue(poseDetection());
		await act(async () => {
			useEditStore.getState().setTool('pose');
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		renderWithProviders(<EditSection />);

		const wrist = screen.getByRole('button', { name: jointName(0, 4) });
		const [x, y] = useEditStore.getState().figures![0].keypoints[4]!;
		fireEvent.keyDown(wrist, { key: 'ArrowUp', shiftKey: true });
		// Shift: 4 steps of 2 picture pixels (more when zoomed out, so a press always shows).
		const [movedX, movedY] = useEditStore.getState().figures![0].keypoints[4]!;
		expect(movedX).toBe(x);
		expect(y - movedY).toBeGreaterThanOrEqual(8);
		expect(screen.getAllByRole('button', { name: /of figure 1$/ })).toHaveLength(17);
	});
});
