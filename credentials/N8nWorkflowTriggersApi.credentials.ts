import { IAuthenticateGeneric, ICredentialType, INodeProperties } from 'n8n-workflow';

export class N8nWorkflowTriggersApi implements ICredentialType {
	name = 'n8nWorkflowTriggersApi';
	displayName = 'N8n Workflow Triggers API';
	documentationUrl = 'https://docs.n8n.io/api/';
	icon = {
		light: 'file:../icons/workflow-triggers.svg',
		dark: 'file:../icons/workflow-triggers.dark.svg',
	} as const;
	properties: INodeProperties[] = [
		{
			displayName: 'n8n Instance URL',
			name: 'baseUrl',
			type: 'string',
			default: 'http://localhost:5678',
			placeholder: 'e.g. http://localhost:5678',
			description: 'The root URL of your n8n instance (without trailing slash)',
			required: true,
		},
		{
			displayName: 'n8n API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			description: 'The API Key generated in your n8n settings',
			required: true,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-N8N-API-KEY': '={{$credentials.apiKey}}',
			},
		},
	};

	test = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/v1/workflows',
		},
	};
}
