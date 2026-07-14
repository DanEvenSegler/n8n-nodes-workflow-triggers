import {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWorkflowBase,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';

async function getWorkflowRepository(): Promise<any> {
	try {
		// Use require.main.require to resolve from n8n's main process node_modules.
		// This bypasses isolated dependency trees and prevents TypEDI Container duplication.
		const mainRequire = require.main ? require.main.require : require;
		
		// n8n uses the '@n8n/di' package for its container services, not standard 'typedi'
		const Container = mainRequire('@n8n/di').Container;

		// Try to resolve WorkflowRepository from @n8n/db or n8n-core
		let WorkflowRepository;
		try {
			WorkflowRepository = mainRequire('@n8n/db').WorkflowRepository;
		} catch {
			try {
				WorkflowRepository = mainRequire('n8n-core').WorkflowRepository;
			} catch {
				// Fallback
			}
		}

		if (WorkflowRepository) {
			const repo = Container.get(WorkflowRepository);
			if (repo) {
				return repo;
			}
		}

		// Fallback to DataSource if WorkflowRepository class isn't directly resolvable
		let typeorm;
		try {
			typeorm = mainRequire('typeorm');
		} catch {
			typeorm = require('typeorm');
		}
		const DataSource = typeorm.DataSource;
		const dataSource = Container.get(DataSource);
		if (dataSource) {
			return dataSource.getRepository('WorkflowEntity');
		}
	} catch {
		// Fail silently and throw below
	}
	throw new Error('Could not retrieve database connection.');
}

function prepareWorkflowForExecution(workflow: IDataObject, targetNodeName: string): IDataObject | null {
	let nodes: IDataObject[] = [];
	if (typeof workflow.nodes === 'string') {
		try {
			nodes = JSON.parse(workflow.nodes) as IDataObject[];
		} catch {
			nodes = [];
		}
	} else if (Array.isArray(workflow.nodes)) {
		nodes = JSON.parse(JSON.stringify(workflow.nodes)) as IDataObject[];
	}

	const targetNode = nodes.find((n) => n.name === targetNodeName);
	if (!targetNode) {
		return null;
	}

	targetNode.type = 'n8n-nodes-base.executeWorkflowTrigger';

	for (const node of nodes) {
		if (node.name !== targetNodeName && (
			node.type === 'n8n-nodes-base.executeWorkflowTrigger' ||
			node.type === 'n8n-nodes-base.start' ||
			node.type === 'n8n-nodes-base.manualTrigger'
		)) {
			node.type = 'n8n-nodes-base.noOp';
		}
	}

	const connections = typeof workflow.connections === 'string'
		? JSON.parse(workflow.connections) as IDataObject
		: JSON.parse(JSON.stringify(workflow.connections || {}));

	return {
		id: workflow.id,
		name: workflow.name,
		active: workflow.active,
		nodes,
		connections,
		settings: typeof workflow.settings === 'string'
			? JSON.parse(workflow.settings) as IDataObject
			: (workflow.settings || {}),
		staticData: typeof workflow.staticData === 'string'
			? JSON.parse(workflow.staticData) as IDataObject
			: (workflow.staticData || {}),
	};
}

export class WorkflowTriggers implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Workflow Triggers',
		name: 'workflowTriggers',
		icon: {
			light: 'file:../../icons/workflow-triggers.svg',
			dark: 'file:../../icons/workflow-triggers.dark.svg',
		},
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["triggerNode"]}}',
		usableAsTool: true,
		description: 'Trigger specific Multiple Manual Trigger nodes programmatically',
		defaults: {
			name: 'Workflow Triggers',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		properties: [
			{
				displayName: 'Workflow Name or ID',
				name: 'workflowId',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getWorkflows',
				},
				default: '',
				required: true,
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Trigger Node Name or ID',
				name: 'triggerNode',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getTriggerNodes',
					loadOptionsDependsOn: ['workflowId'],
				},
				default: '',
				required: true,
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Response Mode',
				name: 'responseMode',
				type: 'options',
				options: [
					{
						name: 'All Nodes Run Data',
						value: 'allNodes',
						description: 'Returns full execution data for all executed nodes',
					},
					{
						name: 'Only Success / Status',
						value: 'success',
						description: 'Returns only execution ID, status, and success boolean',
					},
					{
						name: 'Output of Specific Node',
						value: 'outputNode',
						description: 'Returns the JSON data output by a specific node in the workflow',
					},
				],
				default: 'success',
				description: 'Choose what data to return from the execution',
			},
			{
				displayName: 'Output Node Name or ID',
				name: 'outputNode',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getOutputNodes',
					loadOptionsDependsOn: ['workflowId'],
				},
				displayOptions: {
					show: {
						responseMode: ['outputNode'],
					},
				},
				default: '',
				required: true,
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				options: [
					{
						displayName: 'Fail Node on Workflow Failure',
						name: 'failOnWorkflowFail',
						type: 'boolean',
						default: true,
						description: 'Whether to fail this node if the triggered workflow fails or crashes',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getWorkflows(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const workflowRepository = await getWorkflowRepository();
				if (!workflowRepository) {
					throw new NodeOperationError(this.getNode(), 'Could not retrieve database connection.');
				}
				const workflows = await workflowRepository.find({
					select: ['id', 'name', 'nodes'],
				});

				const options: INodePropertyOptions[] = [];
				for (const wf of workflows) {
					let nodes = wf.nodes;
					if (typeof nodes === 'string') {
						try {
							nodes = JSON.parse(nodes) as IDataObject[];
						} catch {
							nodes = [];
						}
					}
					const hasManualTrigger = Array.isArray(nodes) && nodes.some((node) => {
						const type = node.type as string;
						return type === 'multipleManualTrigger' || (typeof type === 'string' && type.endsWith('.multipleManualTrigger'));
					});
					if (hasManualTrigger) {
						options.push({
							name: (wf.name as string) || (wf.id as string),
							value: wf.id as string,
						});
					}
				}

				options.sort((a, b) => a.name.localeCompare(b.name));
				return options;
			},

			async getTriggerNodes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const workflowId = this.getCurrentNodeParameter('workflowId') as string;
				if (!workflowId) {
					return [];
				}

				const workflowRepository = await getWorkflowRepository();
				if (!workflowRepository) {
					throw new NodeOperationError(this.getNode(), 'Could not retrieve database connection.');
				}
				const wf = await workflowRepository.findOne({ where: { id: workflowId } });
				if (!wf) {
					return [];
				}

				let nodes = wf.nodes;
				if (typeof nodes === 'string') {
					try {
						nodes = JSON.parse(nodes) as IDataObject[];
					} catch {
						nodes = [];
					}
				}

				const options: INodePropertyOptions[] = [];
				if (Array.isArray(nodes)) {
					for (const node of nodes) {
						const type = node.type as string;
						if (type === 'multipleManualTrigger' || (typeof type === 'string' && type.endsWith('.multipleManualTrigger'))) {
							options.push({
								name: (node.name as string) || 'Multiple Manual Trigger',
								value: node.name as string,
							});
						}
					}
				}

				options.sort((a, b) => a.name.localeCompare(b.name));
				return options;
			},

			async getOutputNodes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const workflowId = this.getCurrentNodeParameter('workflowId') as string;
				if (!workflowId) {
					return [];
				}

				const workflowRepository = await getWorkflowRepository();
				if (!workflowRepository) {
					throw new NodeOperationError(this.getNode(), 'Could not retrieve database connection.');
				}
				const wf = await workflowRepository.findOne({ where: { id: workflowId } });
				if (!wf) {
					return [];
				}

				let nodes = wf.nodes;
				if (typeof nodes === 'string') {
					try {
						nodes = JSON.parse(nodes) as IDataObject[];
					} catch {
						nodes = [];
					}
				}

				const options: INodePropertyOptions[] = [];
				if (Array.isArray(nodes)) {
					for (const node of nodes) {
						options.push({
							name: `${node.name as string} (${node.type as string})`,
							value: node.name as string,
						});
					}
				}

				options.sort((a, b) => a.name.localeCompare(b.name));
				return options;
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const workflowRepository = await getWorkflowRepository();
		if (!workflowRepository) {
			throw new NodeOperationError(this.getNode(), 'Could not retrieve database connection.');
		}

		for (let i = 0; i < items.length; i++) {
			try {
				const workflowId = this.getNodeParameter('workflowId', i) as string;
				const triggerNode = this.getNodeParameter('triggerNode', i) as string;
				const responseMode = this.getNodeParameter('responseMode', i) as 'success' | 'outputNode' | 'allNodes';
				const outputNode = this.getNodeParameter('outputNode', i, '') as string;
				const failOnWorkflowFail = this.getNodeParameter('additionalFields.failOnWorkflowFail', i, true) as boolean;

				const workflow = await workflowRepository.findOne({ where: { id: workflowId } });
				if (!workflow) {
					throw new NodeOperationError(this.getNode(), `Workflow with ID "${workflowId}" not found.`, { itemIndex: i });
				}

				const modifiedWorkflow = prepareWorkflowForExecution(workflow, triggerNode);
				if (!modifiedWorkflow) {
					throw new NodeOperationError(this.getNode(), `Target node "${triggerNode}" not found in workflow.`, { itemIndex: i });
				}

				let executionData;
				try {
					executionData = await this.executeWorkflow({ code: modifiedWorkflow as unknown as IWorkflowBase }, [items[i]]);
				} catch (err) {
					if (failOnWorkflowFail) {
						throw new NodeOperationError(this.getNode(), err as Error, { itemIndex: i });
					}
					executionData = { executionId: 'unknown', data: [] };
				}

				const executionId = executionData.executionId;
				let executionOutput: IDataObject | null = null;

				if (responseMode === 'success') {
					executionOutput = {
						success: executionId !== 'unknown',
						status: executionId !== 'unknown' ? 'success' : 'failed',
						executionId,
					};
				} else {
					const executionDetails = await this.getExecutionDataById(executionId);
					const runData = executionDetails?.resultData?.runData || {};

					if (responseMode === 'allNodes') {
						executionOutput = {
							success: executionDetails?.resultData?.error === undefined,
							status: executionDetails?.resultData?.error ? 'failed' : 'success',
							executionId,
							runData,
						};
					} else if (responseMode === 'outputNode') {
						if (!outputNode) {
							throw new NodeOperationError(this.getNode(), 'Output Node name is required when Response Mode is set to Output Node.', { itemIndex: i });
						}

						const nodeRuns = runData[outputNode];
						if (!nodeRuns || nodeRuns.length === 0) {
							executionOutput = {
								success: executionDetails?.resultData?.error === undefined,
								status: executionDetails?.resultData?.error ? 'failed' : 'success',
								executionId,
								message: `No execution data found for node "${outputNode}".`,
								data: [],
							};
						} else {
							const lastRun = nodeRuns[nodeRuns.length - 1];
							const nodeOutput = lastRun.data?.main?.[0] || [];
							const jsonItems = nodeOutput.map((item) => item.json || {});

							executionOutput = {
								success: executionDetails?.resultData?.error === undefined,
								status: executionDetails?.resultData?.error ? 'failed' : 'success',
								executionId,
								node: outputNode,
								data: jsonItems,
							};
						}
					}
				}

				if (executionOutput) {
					returnData.push({
						json: executionOutput,
						pairedItem: {
							item: i,
						},
					});
				}

			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: {
							item: i,
						},
					});
				} else {
					throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				}
			}
		}

		return [returnData];
	}
}
